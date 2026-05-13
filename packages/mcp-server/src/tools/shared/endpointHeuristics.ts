import type { SemanticSearchHit } from "@amrit-brain/vector-search";
import type { WorkflowGraphSections, WorkflowRelationshipEdge } from "./workflowInference.js";
import { displayTypeName } from "./workflowInference.js";

export interface ExtractedEndpoint {
  controller: string;
  httpMethod: string;
  route: string;
  handlerMethod: string;
}

/** Included in tool payloads when `groupingDebug` or `AMRIT_MCP_TIMING=1`. */
export interface EndpointExtractionDiagnostics {
  mappingAnnotationsDetected: number;
  handlerMethodsDetected: number;
  successfulEndpointExtractions: number;
}

const VERB_MAP: Record<string, string> = {
  Get: "GET",
  Post: "POST",
  Put: "PUT",
  Delete: "DELETE",
  Patch: "PATCH",
};

function basenameNoExt(filepath: string): string {
  return displayTypeName(filepath);
}

function normalizePreview(preview: string): string {
  return preview.replace(/\r\n/g, "\n");
}

function normalizeRouteSegment(seg: string): string {
  const s = seg.trim();
  if (!s || s === "/") {
    return "/";
  }
  const withSlash = s.startsWith("/") ? s : `/${s}`;
  return withSlash.replace(/\/+/g, "/");
}

function joinRoutes(prefix: string, path: string): string {
  const p = normalizeRouteSegment(path);
  if (p === "/") {
    return normalizeRouteSegment(prefix);
  }
  const base = prefix.replace(/\/$/, "");
  if (!base) {
    return p;
  }
  return `${base}${p}`.replace(/\/+/g, "/");
}

/**
 * Extract `( ... )` starting at `openParenIndex` (must point at `(`), honoring string literals.
 */
function consumeBalancedParenBlock(text: string, openParenIndex: number): { end: number; inner: string } | null {
  if (text[openParenIndex] !== "(") {
    return null;
  }
  let depth = 0;
  let inStr: '"' | "'" | null = null;
  let escape = false;
  for (let i = openParenIndex; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (c === "\\") {
        escape = true;
        continue;
      }
      if (c === inStr) {
        inStr = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      continue;
    }
    if (c === "(") {
      depth++;
      continue;
    }
    if (c === ")") {
      depth--;
      if (depth === 0) {
        return { end: i + 1, inner: text.slice(openParenIndex + 1, i) };
      }
    }
  }
  return null;
}

function parseFirstPathFromAnnotationInner(inner: string): string {
  const vCurly = inner.match(/(?:value|path)\s*=\s*\{\s*["']([^"']+)["']/);
  if (vCurly?.[1]) {
    return vCurly[1].trim();
  }
  const vEq = inner.match(/(?:value|path)\s*=\s*["']([^"']*)["']/);
  if (vEq?.[1] !== undefined) {
    return (vEq[1] ?? "").trim();
  }
  const lit = inner.match(/["']([/][^"']*)["']/);
  if (lit?.[1]) {
    return lit[1].trim();
  }
  return "";
}

function parseRequestMethodsFromInner(inner: string): string[] {
  const verbs: string[] = [];
  const re = /RequestMethod\.(GET|POST|PUT|DELETE|PATCH)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner)) !== null) {
    verbs.push((m[1] ?? "GET").toUpperCase());
  }
  return verbs;
}

function inferClassLevelPrefix(preview: string): string {
  const pv = normalizePreview(preview);
  const firstVerb = pv.search(/\n\s*@\s*(?:Get|Post|Put|Delete|Patch)Mapping\b/);
  const head = firstVerb >= 0 ? pv.slice(0, firstVerb) : pv.slice(0, 3200);
  const rmRe = /@RequestMapping\b/gi;
  let m: RegExpExecArray | null;
  while ((m = rmRe.exec(head)) !== null) {
    const afterKw = m.index + m[0].length;
    const tail = head.slice(afterKw);
    const ws = tail.match(/^\s*/)?.[0].length ?? 0;
    const p0 = afterKw + ws;
    if (head[p0] !== "(") {
      continue;
    }
    const blk = consumeBalancedParenBlock(head, p0);
    if (!blk) {
      continue;
    }
    const path = parseFirstPathFromAnnotationInner(blk.inner);
    if (path) {
      return normalizeRouteSegment(path).replace(/\/$/, "");
    }
  }
  return "";
}

function findHandlerMethodAfter(preview: string, afterIndex: number): string {
  const slice = preview.slice(afterIndex, afterIndex + 3800);
  const pub = /\bpublic\b/.exec(slice);
  if (!pub) {
    return "";
  }
  const fromPublic = slice.slice(pub.index);
  const m = fromPublic.match(
    /\bpublic\s+(?:static\s+|final\s+|strictfp\s+|synchronized\s+)*(?:@[\w.]+\s*(?:\([^)]*\))?\s+)*(?:<[^>]+>\s*)?(?:[\w.<>,\[\]\s]|\n)+?\s+(\w+)\s*\(\s*(?:\n|,|@|final\s|\/\/|\/\*|\w)/s,
  );
  return m?.[1] ?? "";
}

interface ScannedMapping {
  httpMethod: string;
  pathRaw: string;
  annotationEnd: number;
}

function scanVerbMappings(pv: string): ScannedMapping[] {
  const out: ScannedMapping[] = [];
  const re = /@(Get|Post|Put|Delete|Patch)Mapping\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pv)) !== null) {
    const verbKey = (m[1] ?? "Get") as keyof typeof VERB_MAP;
    const httpMethod = VERB_MAP[verbKey] ?? "GET";
    const kwEnd = m.index + m[0].length;
    const tail = pv.slice(kwEnd);
    const ws = tail.match(/^\s*/)?.[0].length ?? 0;
    const p0 = kwEnd + ws;
    let inner = "";
    let annotationEnd = kwEnd + ws;
    if (pv[p0] === "(") {
      const blk = consumeBalancedParenBlock(pv, p0);
      if (blk) {
        inner = blk.inner;
        annotationEnd = blk.end;
      }
    }
    const pathRaw = parseFirstPathFromAnnotationInner(inner);
    out.push({ httpMethod, pathRaw, annotationEnd });
  }
  return out;
}

function scanRequestMappings(pv: string): ScannedMapping[] {
  const out: ScannedMapping[] = [];
  const classKw = pv.search(/\bpublic\s+class\b/);
  const re = /@RequestMapping\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pv)) !== null) {
    const kwEnd = m.index + m[0].length;
    const tail = pv.slice(kwEnd);
    const ws = tail.match(/^\s*/)?.[0].length ?? 0;
    const p0 = kwEnd + ws;
    if (pv[p0] !== "(") {
      continue;
    }
    const blk = consumeBalancedParenBlock(pv, p0);
    if (!blk) {
      continue;
    }
    const hasRequestMethod = /RequestMethod\./i.test(blk.inner);
    if (classKw >= 0 && m.index < classKw && !hasRequestMethod) {
      continue;
    }
    const methods = parseRequestMethodsFromInner(blk.inner);
    const pathRaw = parseFirstPathFromAnnotationInner(blk.inner);
    const verbs = methods.length ? methods : ["GET"];
    for (const httpMethod of verbs) {
      out.push({ httpMethod, pathRaw, annotationEnd: blk.end });
    }
  }
  return out;
}

/**
 * Extract Spring-style HTTP mappings from chunk preview text (no AST).
 * Supports multiline annotations, multiline method signatures, and @RequestMapping(method = RequestMethod.*).
 */
export function extractEndpointsFromPreview(
  preview: string,
  filepath: string,
  options?: { diagnostics?: boolean },
): ExtractedEndpoint[] | { endpoints: ExtractedEndpoint[]; diagnostics: EndpointExtractionDiagnostics } {
  const controller = basenameNoExt(filepath);
  const pv = normalizePreview(preview);
  const classPrefix = inferClassLevelPrefix(pv);

  let mappingAnnotationsDetected = 0;
  let handlerMethodsDetected = 0;

  const verbScans = scanVerbMappings(pv);
  const reqScans = scanRequestMappings(pv);
  mappingAnnotationsDetected = verbScans.length + reqScans.length;

  const mergedScans: ScannedMapping[] = [...verbScans, ...reqScans];

  const out: ExtractedEndpoint[] = [];
  for (const sm of mergedScans) {
    const route = joinRoutes(classPrefix, sm.pathRaw || "/");
    const handler = findHandlerMethodAfter(pv, sm.annotationEnd);
    if (handler) {
      handlerMethodsDetected++;
    }
    out.push({ controller, httpMethod: sm.httpMethod, route, handlerMethod: handler });
  }

  const dedupe = new Map<string, ExtractedEndpoint>();
  for (const e of out) {
    const key = `${e.controller}|${e.httpMethod}|${e.route}|${e.handlerMethod}`;
    if (!dedupe.has(key)) {
      dedupe.set(key, e);
    }
  }
  const endpoints = [...dedupe.values()];
  const successfulEndpointExtractions = endpoints.length;

  if (options?.diagnostics) {
    return {
      endpoints,
      diagnostics: {
        mappingAnnotationsDetected,
        handlerMethodsDetected,
        successfulEndpointExtractions,
      },
    };
  }
  return endpoints;
}

export function isLikelyControllerHit(hit: SemanticSearchHit): boolean {
  if (hit.moduleType === "controller") {
    return true;
  }
  return /Controller\.(java|ts|kt|js)$/i.test(hit.filepath.replace(/\\/g, "/").split("/").pop() ?? "");
}

/**
 * Optional hints using grouped architecture + relationship edges (same retrieval set).
 */
export function buildEndpointWorkflowHints(
  controllerPreview: string,
  controllerName: string,
  graph: WorkflowGraphSections,
  relationships: WorkflowRelationshipEdge[] | undefined,
): string[] {
  const hints = new Set<string>();
  const prev = controllerPreview;

  if (/validator|@valid|ConstraintValidator|validate\s*\(/i.test(prev)) {
    hints.add("Validation layer detected");
  }
  if (/Repo\b|Repository|\.save\s*\(|\.find\w*\s*\(|JpaRepository|CrudRepository/i.test(prev)) {
    hints.add("Repository interaction suggested");
  }

  for (const s of graph.services) {
    const name = displayTypeName(s.filepath);
    if (name && name !== controllerName && new RegExp(`\\b${escapeRe(name)}\\b`, "i").test(prev)) {
      hints.add(`Linked service: ${name}`);
    }
  }

  if (relationships?.length) {
    for (const r of relationships) {
      if (r.from === controllerName && r.confidence >= 0.48) {
        if (r.relationship === "controller_to_service") {
          hints.add(`Calls: ${r.to}`);
        }
        if (r.relationship === "controller_to_repository") {
          hints.add(`Uses repository: ${r.to}`);
        }
        if (r.relationship === "controller_to_validation") {
          hints.add(`Uses validation component: ${r.to}`);
        }
      }
    }
  }

  return [...hints];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildControllerPreviewMap(hits: SemanticSearchHit[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const h of hits) {
    if (!isLikelyControllerHit(h)) {
      continue;
    }
    const c = basenameNoExt(h.filepath);
    const chunk = h.preview ?? "";
    m.set(c, (m.get(c) ?? "") + "\n" + chunk);
  }
  return m;
}

export interface MergeEndpointsResult {
  endpoints: ExtractedEndpoint[];
  diagnostics?: EndpointExtractionDiagnostics;
}

export function mergeEndpointsFromHits(
  hits: SemanticSearchHit[],
  options?: { diagnostics?: boolean },
): MergeEndpointsResult {
  const previews = buildControllerPreviewMap(hits);
  const map = new Map<string, ExtractedEndpoint>();
  const samplePath = new Map<string, string>();
  let mappingAnnotationsDetected = 0;
  let handlerMethodsDetected = 0;

  for (const h of hits) {
    if (!isLikelyControllerHit(h)) {
      continue;
    }
    const c = basenameNoExt(h.filepath);
    if (!samplePath.has(c)) {
      samplePath.set(c, h.filepath);
    }
  }
  for (const [controllerName, pv] of previews) {
    const fp = samplePath.get(controllerName) ?? `${controllerName}.java`;
    const extracted = extractEndpointsFromPreview(pv, fp, { diagnostics: options?.diagnostics === true });
    const list = Array.isArray(extracted) ? extracted : extracted.endpoints;
    if (options?.diagnostics && !Array.isArray(extracted)) {
      mappingAnnotationsDetected += extracted.diagnostics.mappingAnnotationsDetected;
      handlerMethodsDetected += extracted.diagnostics.handlerMethodsDetected;
    }
    for (const e of list) {
      const key = `${e.controller}|${e.httpMethod}|${e.route}|${e.handlerMethod}`;
      if (!map.has(key)) {
        map.set(key, e);
      }
    }
  }
  const endpoints = [...map.values()].sort((a, b) => a.route.localeCompare(b.route) || a.httpMethod.localeCompare(b.httpMethod));
  if (options?.diagnostics) {
    return {
      endpoints,
      diagnostics: {
        mappingAnnotationsDetected,
        handlerMethodsDetected,
        successfulEndpointExtractions: endpoints.length,
      },
    };
  }
  return { endpoints };
}
