import type { ArchitectureEvidenceEntry, GroupArchitectureHitsResult } from "./resultGrouping.js";

export type WorkflowGraphBucket =
  | "entrypoints"
  | "services"
  | "validations"
  | "repositories"
  | "supportingComponents";

export type WorkflowRelationshipKind =
  | "controller_to_service"
  | "controller_to_repository"
  | "controller_to_supporting"
  | "controller_to_validation"
  | "service_to_repository"
  | "service_to_validation"
  | "service_to_supporting"
  | "supporting_to_service"
  | "semantic_workflow_alignment";

/** Deterministic preview-signal ids (aggregated per edge). */
export type WorkflowEvidenceId =
  | "method_invocation"
  | "autowired_field"
  | "constructor_injection"
  | "private_typed_field"
  | "matching_type_name"
  | "repository_crud_call"
  | "repository_field_injection"
  | "jpa_crud_repository_type_reference"
  | "validation_method_call"
  | "validation_service_injection"
  | "valid_annotation"
  | "constraint_validator_reference"
  | "helper_or_interceptor_call"
  | "cross_service_method_reference"
  | "weak_type_mention";

/** Per-signal weights (sum clamped to 1.0). Tuned for 0.45 / 0.65 / 0.85 tier boundaries. */
const SIGNAL_SCORES: Readonly<Record<WorkflowEvidenceId, number>> = {
  method_invocation: 0.35,
  autowired_field: 0.3,
  constructor_injection: 0.3,
  private_typed_field: 0.22,
  matching_type_name: 0.15,
  repository_crud_call: 0.38,
  repository_field_injection: 0.28,
  jpa_crud_repository_type_reference: 0.22,
  validation_method_call: 0.34,
  validation_service_injection: 0.28,
  valid_annotation: 0.2,
  constraint_validator_reference: 0.26,
  helper_or_interceptor_call: 0.22,
  cross_service_method_reference: 0.46,
  weak_type_mention: 0.12,
};

const MIN_PUBLISH_CONFIDENCE = 0.45;
const MIN_PUBLISH_CONFIDENCE_FALLBACK = 0.38;
/** Only for `controller_to_service` when `method_invocation` + `matching_type_name` are both present. */
const CONTROLLER_TO_SERVICE_INVOCATION_MIN = 0.35;
const SUPPORTING_EDGE_MIN = 0.58;
const SUPPORTING_TO_SERVICE_MIN = 0.52;

export interface WorkflowGraphSections {
  entrypoints: ArchitectureEvidenceEntry[];
  services: ArchitectureEvidenceEntry[];
  validations: ArchitectureEvidenceEntry[];
  repositories: ArchitectureEvidenceEntry[];
  supportingComponents: ArchitectureEvidenceEntry[];
}

export interface WorkflowRelationshipEdge {
  from: string;
  to: string;
  relationship: WorkflowRelationshipKind;
  confidence: number;
  /** Short summary for demos; details live in `evidence`. */
  reason: string;
  evidence: WorkflowEvidenceId[];
}

export interface RelationshipInferenceDiagnostics {
  candidateRelationshipsEvaluated: number;
  relationshipsAccepted: number;
  relationshipsRejected: Array<{
    from: string;
    to: string;
    relationship: WorkflowRelationshipKind;
    reason: string;
    confidence: number;
    evidence: WorkflowEvidenceId[];
  }>;
}

export interface InferWorkflowRelationshipsResult {
  edges: WorkflowRelationshipEdge[];
  diagnostics?: RelationshipInferenceDiagnostics;
}

export function buildWorkflowGraphFromGrouped(grouped: GroupArchitectureHitsResult): WorkflowGraphSections {
  return {
    entrypoints: grouped.controllers,
    services: grouped.services,
    validations: grouped.validations,
    repositories: grouped.repositories,
    supportingComponents: grouped.supportingComponents,
  };
}

function fileBasename(filepath: string): string {
  return filepath.replace(/\\/g, "/").split("/").pop() ?? filepath;
}

/** Display name without extension (workflow paths + readable edges). */
export function displayTypeName(filepath: string): string {
  return fileBasename(filepath).replace(/\.(java|ts|kt|js)$/i, "");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toLowerCamelCase(pascal: string): string {
  if (!pascal || !/^[A-Z]/.test(pascal)) {
    return pascal;
  }
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/** Type / identifier stems to match in previews (PascalCase, camelCase, de-Impl, lowercase). */
export function stemAliasesForFilepath(filepath: string): string[] {
  const base = fileBasename(filepath);
  const noExt = base.replace(/\.(java|ts|kt|js)$/i, "");
  const out: string[] = [];
  const add = (x: string) => {
    if (x.length >= 2) {
      out.push(x);
    }
  };
  if (noExt.length >= 2) {
    add(noExt);
    if (noExt.endsWith("Impl") && noExt.length > 4) {
      const withoutImpl = noExt.slice(0, -4);
      add(withoutImpl);
      add(withoutImpl.toLowerCase());
      add(toLowerCamelCase(withoutImpl));
    }
    add(noExt.toLowerCase());
    add(toLowerCamelCase(noExt));
  }
  const uniq = [...new Set(out)];
  uniq.sort((a, b) => b.length - a.length);
  return uniq;
}

function previewMentionsStem(preview: string, stem: string): boolean {
  if (stem.length < 2) {
    return false;
  }
  return new RegExp(`\\b${escapeRegex(stem)}\\b`, "i").test(preview);
}

function rawEvidenceScore(evidence: WorkflowEvidenceId[]): number {
  let sum = 0;
  for (const id of evidence) {
    sum += SIGNAL_SCORES[id] ?? 0;
  }
  return sum;
}

function pickBestStemForEvidence(
  preview: string,
  stems: string[],
  relationship: WorkflowRelationshipKind,
): { stem: string; evidence: WorkflowEvidenceId[] } | undefined {
  let best: { stem: string; evidence: WorkflowEvidenceId[]; score: number } | undefined;
  for (const s of stems) {
    if (!previewMentionsStem(preview, s)) {
      continue;
    }
    const evidence = collectEvidence(preview, s, relationship);
    if (evidence.length === 0) {
      continue;
    }
    const score = rawEvidenceScore(evidence);
    if (!best || score > best.score) {
      best = { stem: s, evidence, score };
    }
  }
  if (!best) {
    return undefined;
  }
  return { stem: best.stem, evidence: best.evidence };
}

function uniqueEvidence(ids: WorkflowEvidenceId[]): WorkflowEvidenceId[] {
  return [...new Set(ids)];
}

function aggregateConfidence(evidence: WorkflowEvidenceId[]): number {
  let sum = 0;
  for (const id of evidence) {
    sum += SIGNAL_SCORES[id] ?? 0;
  }
  return Math.min(1, Math.round(sum * 100) / 100);
}

function deriveReason(evidence: WorkflowEvidenceId[]): string {
  if (evidence.length === 0) {
    return "no_evidence";
  }
  const sorted = [...evidence].sort((a, b) => (SIGNAL_SCORES[b] ?? 0) - (SIGNAL_SCORES[a] ?? 0));
  const top = sorted.slice(0, 3).join("+");
  return evidence.length > 3 ? `aggregated:${top}+…` : `aggregated:${top}`;
}

function relationshipForBuckets(
  from: WorkflowGraphBucket,
  to: WorkflowGraphBucket,
): WorkflowRelationshipKind | null {
  if (from === "entrypoints" && to === "services") {
    return "controller_to_service";
  }
  if (from === "entrypoints" && to === "repositories") {
    return "controller_to_repository";
  }
  if (from === "entrypoints" && to === "supportingComponents") {
    return "controller_to_supporting";
  }
  if (from === "entrypoints" && to === "validations") {
    return "controller_to_validation";
  }
  if (from === "services" && to === "repositories") {
    return "service_to_repository";
  }
  if (from === "services" && to === "validations") {
    return "service_to_validation";
  }
  if (from === "services" && to === "supportingComponents") {
    return "service_to_supporting";
  }
  if (from === "supportingComponents" && to === "services") {
    return "supporting_to_service";
  }
  if (from === "services" && to === "services") {
    return "semantic_workflow_alignment";
  }
  return null;
}

function hasAutowiredNearType(preview: string, typeStem: string): boolean {
  const e = escapeRegex(typeStem);
  return new RegExp(`@(?:Autowired|Inject|Resource|Qualifier)\\s+[^\\n]{0,360}?\\b${e}\\b`, "i").test(preview);
}

function hasConstructorInjection(preview: string, typeStem: string): boolean {
  const e = escapeRegex(typeStem);
  return new RegExp(`\\([^\\)]*\\b${e}\\b[^\\)]*\\)\\s*(?:throws\\s+[^{]*)?\\{`, "is").test(preview);
}

function hasPrivateTypedField(preview: string, typeStem: string): boolean {
  const e = escapeRegex(typeStem);
  return new RegExp(
    `private\\s+(?:final\\s+)?(?:[\\w.<>,\\s]+)\\s+\\b${e}\\b\\s+[a-z][a-zA-Z0-9]*\\s*[;=]`,
    "i",
  ).test(preview);
}

function hasMethodInvocationOnType(preview: string, typeStem: string): boolean {
  const e = escapeRegex(typeStem);
  return new RegExp(`\\b${e}\\b[\\s\\n]*\\.[\\s\\n]*\\w+[\\s\\n]*\\(`, "i").test(preview);
}

function hasRepositoryCrudCall(preview: string, typeStem: string): boolean {
  const e = escapeRegex(typeStem);
  return new RegExp(
    `\\b${e}\\b[\\s\\n]*\\.[\\s\\n]*(save|saveAll|saveAndFlush|persist|merge|flush|find|findAll|findBy|getBy|getOne|read|delete|remove|exists|count|update|deleteAll|deleteBy|insert)\\w*[\\s\\n]*\\(`,
    "i",
  ).test(preview);
}

function hasJpaOrCrudRepositoryMarker(preview: string, typeStem: string): boolean {
  if (!previewMentionsStem(preview, typeStem)) {
    return false;
  }
  return /\bJpaRepository\b|\bCrudRepository\b|\bPagingAndSortingRepository\b/i.test(preview);
}

function collectControllerToServiceEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("autowired_field");
  }
  if (hasConstructorInjection(preview, stem)) {
    ev.push("constructor_injection");
  }
  if (hasPrivateTypedField(preview, stem)) {
    ev.push("private_typed_field");
  }
  if (hasMethodInvocationOnType(preview, stem)) {
    ev.push("method_invocation");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectControllerToRepositoryEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("autowired_field");
  }
  if (hasRepositoryCrudCall(preview, stem)) {
    ev.push("repository_crud_call");
  }
  if (hasPrivateTypedField(preview, stem)) {
    ev.push("private_typed_field");
  }
  if (hasJpaOrCrudRepositoryMarker(preview, stem)) {
    ev.push("jpa_crud_repository_type_reference");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectControllerToSupportingEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("autowired_field");
  }
  if (hasMethodInvocationOnType(preview, stem)) {
    ev.push("helper_or_interceptor_call");
  }
  if (hasConstructorInjection(preview, stem)) {
    ev.push("constructor_injection");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectControllerToValidationEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const e = escapeRegex(stem);
  const ev: WorkflowEvidenceId[] = [];
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("validation_service_injection");
  }
  if (new RegExp(`\\b${e}\\b[\\s\\n]*\\.[\\s\\n]*validate\\w*[\\s\\n]*\\(`, "i").test(preview)) {
    ev.push("validation_method_call");
  }
  if (/@valid\b/i.test(preview) && previewMentionsStem(preview, stem)) {
    ev.push("valid_annotation");
  }
  if (/ConstraintValidator/i.test(preview) && previewMentionsStem(preview, stem)) {
    ev.push("constraint_validator_reference");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectServiceToRepositoryEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasRepositoryCrudCall(preview, stem)) {
    ev.push("repository_crud_call");
  }
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("repository_field_injection");
  }
  if (hasPrivateTypedField(preview, stem)) {
    ev.push("private_typed_field");
  }
  if (hasJpaOrCrudRepositoryMarker(preview, stem)) {
    ev.push("jpa_crud_repository_type_reference");
  }
  if (hasConstructorInjection(preview, stem)) {
    ev.push("constructor_injection");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectServiceToValidationEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const e = escapeRegex(stem);
  const ev: WorkflowEvidenceId[] = [];
  if (new RegExp(`\\b${e}\\b[\\s\\n]*\\.[\\s\\n]*(validate|isValid|assertValid)\\w*[\\s\\n]*\\(`, "i").test(preview)) {
    ev.push("validation_method_call");
  }
  if (new RegExp(`\\bvalidation\\w*[\\s\\n]*\\.[\\s\\n]*\\w+[\\s\\n]*\\([^\\)]*\\b${e}\\b`, "i").test(preview)) {
    ev.push("validation_method_call");
  }
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("validation_service_injection");
  }
  if (/@valid\b/i.test(preview) && previewMentionsStem(preview, stem)) {
    ev.push("valid_annotation");
  }
  if (/ConstraintValidator/i.test(preview) && previewMentionsStem(preview, stem)) {
    ev.push("constraint_validator_reference");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectServiceToSupportingEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("autowired_field");
  }
  if (hasMethodInvocationOnType(preview, stem)) {
    ev.push("helper_or_interceptor_call");
  }
  if (hasConstructorInjection(preview, stem)) {
    ev.push("constructor_injection");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectSupportingToServiceEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasMethodInvocationOnType(preview, stem)) {
    ev.push("method_invocation");
  }
  if (hasAutowiredNearType(preview, stem)) {
    ev.push("autowired_field");
  }
  if (hasConstructorInjection(preview, stem)) {
    ev.push("constructor_injection");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("matching_type_name");
  }
  return uniqueEvidence(ev);
}

function collectSemanticServiceEvidence(preview: string, stem: string): WorkflowEvidenceId[] {
  const ev: WorkflowEvidenceId[] = [];
  if (hasMethodInvocationOnType(preview, stem)) {
    ev.push("cross_service_method_reference");
  }
  if (previewMentionsStem(preview, stem)) {
    ev.push("weak_type_mention");
  }
  return uniqueEvidence(ev);
}

function collectEvidence(
  preview: string,
  stem: string,
  relationship: WorkflowRelationshipKind,
): WorkflowEvidenceId[] {
  switch (relationship) {
    case "controller_to_service":
      return collectControllerToServiceEvidence(preview, stem);
    case "controller_to_repository":
      return collectControllerToRepositoryEvidence(preview, stem);
    case "controller_to_supporting":
      return collectControllerToSupportingEvidence(preview, stem);
    case "controller_to_validation":
      return collectControllerToValidationEvidence(preview, stem);
    case "service_to_repository":
      return collectServiceToRepositoryEvidence(preview, stem);
    case "service_to_validation":
      return collectServiceToValidationEvidence(preview, stem);
    case "service_to_supporting":
      return collectServiceToSupportingEvidence(preview, stem);
    case "supporting_to_service":
      return collectSupportingToServiceEvidence(preview, stem);
    case "semantic_workflow_alignment":
      return collectSemanticServiceEvidence(preview, stem);
    default:
      return [];
  }
}

function shouldSuppressSupportingEdge(rel: WorkflowRelationshipKind, evidence: WorkflowEvidenceId[], conf: number): boolean {
  if (rel === "semantic_workflow_alignment") {
    return conf < MIN_PUBLISH_CONFIDENCE || evidence.every((e) => e === "weak_type_mention");
  }
  if (rel === "supporting_to_service") {
    const strong = evidence.some(
      (e) => e === "method_invocation" || e === "autowired_field" || e === "constructor_injection",
    );
    return conf < SUPPORTING_TO_SERVICE_MIN || !strong;
  }
  if (rel === "controller_to_supporting" || rel === "service_to_supporting") {
    const strong = evidence.some(
      (e) =>
        e === "autowired_field" ||
        e === "constructor_injection" ||
        e === "method_invocation" ||
        e === "helper_or_interceptor_call",
    );
    return conf < SUPPORTING_EDGE_MIN || !strong;
  }
  return false;
}

function buildEdge(
  from: string,
  to: string,
  relationship: WorkflowRelationshipKind,
  evidence: WorkflowEvidenceId[],
): WorkflowRelationshipEdge | null {
  if (evidence.length === 0) {
    return null;
  }
  const conf = aggregateConfidence(evidence);
  if (shouldSuppressSupportingEdge(relationship, evidence, conf)) {
    return null;
  }
  return {
    from,
    to,
    relationship,
    confidence: conf,
    reason: deriveReason(evidence),
    evidence,
  };
}

function mergeEdgesByKey(edges: WorkflowRelationshipEdge[]): WorkflowRelationshipEdge[] {
  const m = new Map<string, WorkflowRelationshipEdge>();
  for (const e of edges) {
    const key = `${e.from}|${e.to}|${e.relationship}`;
    const prev = m.get(key);
    if (!prev || prev.confidence < e.confidence) {
      m.set(key, e);
    }
  }
  return [...m.values()];
}

/** Published edges shown to clients / used for workflowPaths. */
function isEdgePublishable(e: WorkflowRelationshipEdge): boolean {
  if (e.confidence >= MIN_PUBLISH_CONFIDENCE) {
    return true;
  }
  if (e.relationship === "controller_to_service") {
    if (e.confidence >= MIN_PUBLISH_CONFIDENCE_FALLBACK) {
      return true;
    }
    if (
      e.confidence >= CONTROLLER_TO_SERVICE_INVOCATION_MIN &&
      e.evidence.includes("method_invocation") &&
      e.evidence.includes("matching_type_name")
    ) {
      return true;
    }
  }
  return false;
}

function applyControllerServiceFallback(
  graph: WorkflowGraphSections,
  merged: WorkflowRelationshipEdge[],
): WorkflowRelationshipEdge[] {
  const published = merged.filter(isEdgePublishable);
  const byKey = new Map<string, WorkflowRelationshipEdge>();
  for (const e of published) {
    byKey.set(`${e.from}|${e.to}|${e.relationship}`, e);
  }
  const entryNames = new Set(graph.entrypoints.map((x) => displayTypeName(x.filepath)));
  for (const ep of entryNames) {
    const hasStrong = [...byKey.values()].some(
      (e) => e.from === ep && e.relationship === "controller_to_service" && e.confidence >= MIN_PUBLISH_CONFIDENCE,
    );
    if (hasStrong) {
      continue;
    }
    const weak = merged
      .filter(
        (e) =>
          e.from === ep &&
          e.relationship === "controller_to_service" &&
          e.confidence < MIN_PUBLISH_CONFIDENCE &&
          isEdgePublishable(e),
      )
      .sort((a, b) => b.confidence - a.confidence)[0];
    if (weak) {
      byKey.set(`${weak.from}|${weak.to}|${weak.relationship}`, {
        ...weak,
        reason: `${weak.reason};fallback_weak_controller_service`,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => b.confidence - a.confidence);
}

type GraphNode = { entry: ArchitectureEvidenceEntry; bucket: WorkflowGraphBucket };

function flattenGraph(graph: WorkflowGraphSections): GraphNode[] {
  return [
    ...graph.entrypoints.map((entry) => ({ entry, bucket: "entrypoints" as const })),
    ...graph.services.map((entry) => ({ entry, bucket: "services" as const })),
    ...graph.validations.map((entry) => ({ entry, bucket: "validations" as const })),
    ...graph.repositories.map((entry) => ({ entry, bucket: "repositories" as const })),
    ...graph.supportingComponents.map((entry) => ({ entry, bucket: "supportingComponents" as const })),
  ];
}

function appendRelationshipReject(
  list: RelationshipInferenceDiagnostics["relationshipsRejected"],
  row: RelationshipInferenceDiagnostics["relationshipsRejected"][number],
  max: number,
): void {
  if (list.length >= max) {
    return;
  }
  const sig = `${row.from}|${row.to}|${row.relationship}|${row.reason}|${row.confidence.toFixed(3)}`;
  if (list.some((x) => `${x.from}|${x.to}|${x.relationship}|${x.reason}|${x.confidence.toFixed(3)}` === sig)) {
    return;
  }
  list.push(row);
}

/**
 * Preview-only relationship hints with aggregated evidence scores (not AST / static analysis).
 */
export function inferWorkflowRelationships(
  graph: WorkflowGraphSections,
  options?: { diagnostics?: boolean },
): InferWorkflowRelationshipsResult {
  const nodes = flattenGraph(graph);
  const assembled: WorkflowRelationshipEdge[] = [];
  const rejected: RelationshipInferenceDiagnostics["relationshipsRejected"] = [];
  const maxDiag = 30;
  let candidateRelationshipsEvaluated = 0;

  for (const source of nodes) {
    const pv = source.entry.preview ?? "";
    if (!pv.trim()) {
      continue;
    }
    for (const target of nodes) {
      if (source.entry.chunkId === target.entry.chunkId) {
        continue;
      }
      const rel = relationshipForBuckets(source.bucket, target.bucket);
      if (!rel) {
        continue;
      }
      candidateRelationshipsEvaluated++;
      const stems = stemAliasesForFilepath(target.entry.filepath);
      const pick = pickBestStemForEvidence(pv, stems, rel);
      if (!pick) {
        continue;
      }
      const from = displayTypeName(source.entry.filepath);
      const to = displayTypeName(target.entry.filepath);
      const edge = buildEdge(from, to, rel, pick.evidence);
      if (edge) {
        assembled.push(edge);
      } else if (options?.diagnostics) {
        const conf = aggregateConfidence(pick.evidence);
        const reason = shouldSuppressSupportingEdge(rel, pick.evidence, conf)
          ? "supporting_edge_suppressed"
          : "no_evidence";
        appendRelationshipReject(rejected, { from, to, relationship: rel, reason, confidence: conf, evidence: pick.evidence }, maxDiag);
      }
    }
  }

  const merged = mergeEdgesByKey(assembled);
  const edges = applyControllerServiceFallback(graph, merged);

  if (options?.diagnostics) {
    for (const e of merged) {
      if (!isEdgePublishable(e)) {
        appendRelationshipReject(
          rejected,
          {
            from: e.from,
            to: e.to,
            relationship: e.relationship,
            reason: "confidence_below_threshold",
            confidence: e.confidence,
            evidence: e.evidence,
          },
          maxDiag,
        );
      }
    }
    return {
      edges,
      diagnostics: {
        candidateRelationshipsEvaluated,
        relationshipsAccepted: edges.length,
        relationshipsRejected: rejected,
      },
    };
  }

  return { edges };
}

const PATH_EDGE_REL = new Set<WorkflowRelationshipKind>([
  "controller_to_service",
  "controller_to_repository",
  "controller_to_validation",
  "service_to_repository",
  "service_to_validation",
]);

/**
 * Greedy readable chains from controllers along strongest published edges (no full graph analysis).
 */
export function synthesizeWorkflowPaths(
  graph: WorkflowGraphSections,
  relationships: WorkflowRelationshipEdge[],
  options?: { maxDepth?: number; maxPaths?: number },
): string[][] {
  /** Max nodes in a path (controller → …); `maxDepth` option keeps the public name stable. */
  const maxNodes = options?.maxDepth ?? 5;
  const maxPaths = options?.maxPaths ?? 12;
  const paths: string[][] = [];

  const edgeUsableForPath = (e: WorkflowRelationshipEdge): boolean => isEdgePublishable(e);

  const byFrom = new Map<string, WorkflowRelationshipEdge[]>();
  for (const e of relationships) {
    if (!edgeUsableForPath(e) || !PATH_EDGE_REL.has(e.relationship)) {
      continue;
    }
    const list = byFrom.get(e.from) ?? [];
    list.push(e);
    byFrom.set(e.from, list);
  }
  for (const [, list] of byFrom) {
    list.sort((a, b) => b.confidence - a.confidence);
  }

  const entryNames = graph.entrypoints.map((x) => displayTypeName(x.filepath));

  function walk(path: string[]): void {
    if (paths.length >= maxPaths) {
      return;
    }
    if (path.length >= maxNodes) {
      if (path.length >= 2) {
        paths.push([...path]);
      }
      return;
    }
    const current = path[path.length - 1] ?? "";
    const outs = byFrom.get(current) ?? [];
    const nexts = outs.filter((e) => !path.includes(e.to));
    if (nexts.length === 0) {
      if (path.length >= 2) {
        paths.push([...path]);
      }
      return;
    }
    let branched = 0;
    for (const e of nexts) {
      if (paths.length >= maxPaths || branched >= 2) {
        break;
      }
      walk([...path, e.to]);
      branched += 1;
    }
  }

  for (const ep of entryNames) {
    if (paths.length >= maxPaths) {
      break;
    }
    walk([ep]);
  }

  const uniq = new Set<string>();
  const out: string[][] = [];
  for (const p of paths) {
    const key = p.join("→");
    if (!uniq.has(key) && p.length >= 2) {
      uniq.add(key);
      out.push(p);
    }
  }
  return out.sort((a, b) => b.length - a.length);
}
