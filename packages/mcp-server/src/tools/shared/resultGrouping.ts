import type { SemanticSearchHit } from "@amrit-brain/vector-search";

export type ArchitectureEvidenceEntry = Pick<
  SemanticSearchHit,
  | "chunkId"
  | "repoName"
  | "filepath"
  | "moduleType"
  | "chunkType"
  | "similarity"
  | "finalScore"
  | "startLine"
  | "endLine"
  | "preview"
> & {
  /** Present only when `groupingDebug` is enabled on the grouping call. */
  groupingReason?: string;
};

export interface ArchitectureGroupedSections {
  controllers: ArchitectureEvidenceEntry[];
  services: ArchitectureEvidenceEntry[];
  repositories: ArchitectureEvidenceEntry[];
  validations: ArchitectureEvidenceEntry[];
  supportingComponents: ArchitectureEvidenceEntry[];
}

export interface GroupingDebugSuppressedEntry {
  chunkId: string;
  filepath: string;
  suppressionReason: string;
}

export interface GroupArchitectureHitsResult extends ArchitectureGroupedSections {
  omittedLowSignalCount: number;
  /** Only populated when `groupingDebug` is true. */
  groupingDebug?: {
    suppressed: GroupingDebugSuppressedEntry[];
  };
}

export interface GroupArchitectureOptions {
  /**
   * User/domain hint (e.g. `teleconsultation`) used only for post-retrieval path/preview heuristics.
   */
  domainHint?: string;
  /** When true, include `groupingReason` on entries and `groupingDebug.suppressed` for tuning. */
  groupingDebug?: boolean;
}

/** Minimum weighted score to place a chunk in `validations[]`. */
export const VALIDATION_SCORE_THRESHOLD = 5;

/** Validation scores at or above this ignore domain-alignment demotion. */
export const VALIDATION_STRONG_SCORE_FOR_DOMAIN = 8;

const NORM_SEP = /\\/g;

const PREVIEW_VALIDATION_SCAN_MAX = 2400;
const PREVIEW_DOMAIN_SCAN_MAX = 1600;

const DOMAIN_TOKEN_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "architecture",
  "workflow",
  "service",
  "services",
  "controller",
  "validation",
  "domain",
]);

/** Path segments / folder names that usually indicate shared infrastructure (not primary workflow). */
const SUPPORTING_PATH_SEGMENTS =
  /(^|\/)(common|commons|shared|utils?|utilities|helpers?|helper|mappers?|mapper|adapters?|adapter|interceptors?|interceptor|wrappers?|wrapper|infrastructure|infra|integrations?|integration|clients?|client|facades?|facade|delegates?|delegate|builders?|builder|providers?|provider|factories?|factory|listeners?|listener|consumers?|consumer|producers?|producer|schedulers?|scheduler|tasks?|task|events?|event)(\/|$)/i;

function normalizePath(hit: Pick<SemanticSearchHit, "filepath">): string {
  return hit.filepath.replace(NORM_SEP, "/");
}

function previewLower(hit: Pick<SemanticSearchHit, "preview">): string {
  const p = hit.preview.slice(0, PREVIEW_VALIDATION_SCAN_MAX);
  return p.toLowerCase();
}

export function domainTokensFromHint(domainHint: string | undefined): string[] {
  if (!domainHint?.trim()) {
    return [];
  }
  return domainHint
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .filter((t) => t.length >= 3 && !DOMAIN_TOKEN_STOPWORDS.has(t));
}

function pathContainsDomainToken(normPath: string, tokens: string[]): boolean {
  if (!tokens.length) {
    return false;
  }
  const lower = normPath.toLowerCase();
  return tokens.some((t) => lower.includes(t));
}

function filenameContainsDomainToken(normPath: string, tokens: string[]): boolean {
  if (!tokens.length) {
    return false;
  }
  const base = (normPath.split("/").pop() ?? normPath).toLowerCase();
  return tokens.some((t) => base.includes(t));
}

export function previewContainsDomainToken(preview: string, tokens: string[]): boolean {
  if (!tokens.length || !preview) {
    return false;
  }
  const pl = preview.slice(0, PREVIEW_DOMAIN_SCAN_MAX).toLowerCase();
  return tokens.some((t) => pl.includes(t));
}

/** Path, filename, or preview substring match (post-retrieval only; does not change retrieval). */
export function hasDomainAlignment(hit: SemanticSearchHit, tokens: string[]): boolean {
  if (!tokens.length) {
    return true;
  }
  const norm = normalizePath(hit);
  return (
    pathContainsDomainToken(norm, tokens) ||
    filenameContainsDomainToken(norm, tokens) ||
    previewContainsDomainToken(hit.preview ?? "", tokens)
  );
}

/** Stricter alignment: package/path or filename only (preview ignored). */
export function hasPathOrFilenameDomainAlignment(hit: SemanticSearchHit, tokens: string[]): boolean {
  if (!tokens.length) {
    return true;
  }
  const norm = normalizePath(hit);
  return pathContainsDomainToken(norm, tokens) || filenameContainsDomainToken(norm, tokens);
}

/** Signals that a chunk should stay visible even if it looks like a tiny declaration. */
function hasValidationContractSignal(preview: string): boolean {
  return /(@valid|constraintvalidator|constraintviolation|validator|implements\s+constraint|validation\s+group|validationmessage)/i.test(
    preview,
  );
}

function hasSubstantiveTypeBody(preview: string): boolean {
  const innerMatch = preview.match(/\{([\s\S]{0,4000})\}/);
  const inner = innerMatch?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  if (inner.length < 12) {
    return false;
  }
  return /[();=<>@]/.test(inner);
}

function computeLowSignalSuppressReason(
  hit: Pick<SemanticSearchHit, "filepath" | "preview" | "chunkType">,
): string | undefined {
  const norm = normalizePath(hit);
  const lower = norm.toLowerCase();
  const file = norm.split("/").pop() ?? norm;
  const preview = hit.preview ?? "";
  const previewTrim = preview.trim();

  if (/(^|\/)(dto|dtos)(\/|$)/.test(lower)) {
    return "dto_path_segment";
  }
  if (/\bdto\.(java|ts|kt)$/i.test(file)) {
    return "dto_filename";
  }
  if (/\b(request|response)dto\.(java|ts|kt)$/i.test(file)) {
    return "request_response_dto_filename";
  }
  if (/\b(request|response)\.(java|ts|kt)$/i.test(file) && /(dto|dtos|payload|model)/i.test(lower)) {
    return "model_request_response_wrapper";
  }

  if (hasValidationContractSignal(preview)) {
    return undefined;
  }

  if (previewTrim.length > 0 && previewTrim.length < 48) {
    const pl = previewTrim.toLowerCase();
    const hasOrchestrationHint =
      /\b(orchestrat|coordinat|workflow|transaction|dispatch|invoke|integrat|pipeline|handler|process)\b/i.test(
        pl,
      );
    if (!hasOrchestrationHint && /\b(interface|class|enum)\b/.test(pl) && /\{\s*\}/.test(pl)) {
      return "tiny_empty_type_preview";
    }
  }

  if (/^\s*public\s+interface\s+\w[\w$]*\s*(\{|\s)/m.test(preview) || /\bpublic\s+interface\s+\w[\w$]*\b/.test(preview)) {
    if (!hasSubstantiveTypeBody(preview) && !hasValidationContractSignal(preview)) {
      if (/\{\s*\}\s*$/.test(preview.replace(/\s+/g, " ").trim()) || /\{\s*\}/.test(preview)) {
        return "empty_or_marker_interface";
      }
    }
  }

  if (/\bpublic\s+(final\s+)?class\s+\w[\w$]*\b/.test(preview) && /\{\s*\}/.test(preview) && previewTrim.length < 120) {
    return "trivial_empty_class";
  }

  if (/\binterface\s+\w*Service\b/i.test(preview) && previewTrim.length < 90 && !hasSubstantiveTypeBody(preview)) {
    return "tiny_service_interface_shell";
  }

  return undefined;
}

/**
 * DTO / thin wrappers plus conservative “empty / noise declaration” filtering.
 */
export function isLowSignalArchitectureChunk(
  hit: Pick<SemanticSearchHit, "filepath" | "preview" | "chunkType">,
): boolean {
  return computeLowSignalSuppressReason(hit) !== undefined;
}

/** When present, matches {@link computeLowSignalSuppressReason} for suppressed chunks. */
export function lowSignalSuppressionReason(
  hit: Pick<SemanticSearchHit, "filepath" | "preview" | "chunkType">,
): string | undefined {
  return computeLowSignalSuppressReason(hit);
}

function toEntry(hit: SemanticSearchHit, groupingReason?: string): ArchitectureEvidenceEntry {
  const base: ArchitectureEvidenceEntry = {
    chunkId: hit.chunkId,
    repoName: hit.repoName,
    filepath: hit.filepath,
    moduleType: hit.moduleType,
    chunkType: hit.chunkType,
    similarity: hit.similarity,
    finalScore: hit.finalScore,
    startLine: hit.startLine,
    endLine: hit.endLine,
    preview: hit.preview,
  };
  if (groupingReason) {
    base.groupingReason = groupingReason;
  }
  return base;
}

function isControllerSignal(hit: SemanticSearchHit): boolean {
  if (hit.moduleType === "controller") {
    return true;
  }
  const base = normalizePath(hit).split("/").pop() ?? hit.filepath;
  return /Controller\.(java|ts|js)$/i.test(base);
}

function isServiceFilename(hit: SemanticSearchHit): boolean {
  const base = normalizePath(hit).split("/").pop() ?? hit.filepath;
  return /(ServiceImpl|Service)\.(java|ts|js)$/i.test(base);
}

/** True for workflow-style services (excludes *Repo* primary classification). */
function isServiceLike(hit: SemanticSearchHit): boolean {
  if (isRepositoryArchitectureHit(hit)) {
    return false;
  }
  if (hit.moduleType === "service") {
    return true;
  }
  return isServiceFilename(hit);
}

function isSupportingInfrastructurePath(hit: SemanticSearchHit): boolean {
  const norm = normalizePath(hit);
  return SUPPORTING_PATH_SEGMENTS.test(norm);
}

/**
 * Deterministic Spring Data / persistence repository detection for architecture grouping.
 * Reusable by future trace / dependency tools.
 */
export function isRepositoryArchitectureHit(hit: SemanticSearchHit): boolean {
  const norm = normalizePath(hit);
  const lower = norm.toLowerCase();
  const file = norm.split("/").pop() ?? norm;
  const pl = previewLower(hit);

  if (/(^|\/)repo(\/|$)/.test(lower) || /(^|\/)repos(\/|$)/.test(lower) || /(^|\/)repository(\/|$)/.test(lower)) {
    return true;
  }

  if (/\b[A-Za-z][A-Za-z0-9]*Repository\.(java|ts|kt)$/i.test(file)) {
    return true;
  }
  if (/\b[A-Za-z][A-Za-z0-9]*Repo\.(java|ts|kt)$/i.test(file)) {
    return true;
  }

  if (/extends\s+JpaRepository|extends\s+CrudRepository|extends\s+PagingAndSortingRepository/i.test(pl)) {
    return true;
  }
  if (/@Repository\b/.test(pl)) {
    return true;
  }
  if (/import\s+org\.springframework\.data\.(jpa\.)?repository\./i.test(pl)) {
    return true;
  }
  if (/import\s+org\.springframework\.data\.(mongodb|redis|cassandra)\.repository\./i.test(pl)) {
    return true;
  }

  return false;
}

/**
 * Weighted validation confidence (post-retrieval). Sum must reach {@link VALIDATION_SCORE_THRESHOLD} for `validations[]`.
 */
export function computeValidationScore(hit: SemanticSearchHit): number {
  const norm = normalizePath(hit);
  const pathLower = norm.toLowerCase();
  const file = norm.split("/").pop() ?? norm;
  const baseLower = file.toLowerCase();
  const pl = previewLower(hit);

  let score = 0;

  if (/\/validation\//.test(pathLower) || /\/validator\//.test(pathLower) || /\.validation\./.test(pathLower)) {
    score += 5;
  } else if (/validat|constraint|bindingresult/.test(pathLower)) {
    score += 3;
  }

  if (/validator/.test(baseLower) && !/repository/.test(baseLower)) {
    score += 5;
  } else if (/validation/.test(baseLower) && /\.(java|ts|kt)$/i.test(file)) {
    score += 5;
  }

  if (/constraintvalidator/i.test(pl)) {
    score += 5;
  }
  if (/@valid\b/i.test(pl)) {
    score += 4;
  }
  if (/\bvalidate[a-z0-9_]*\s*\(/i.test(pl)) {
    score += 4;
  }

  if (/@preauthorize|@postauthorize|@secured\b/i.test(pl)) {
    score += 2;
  }
  if (/\bpermission(s)?\s+(check|denied|required|grant)\b/i.test(pl)) {
    score += 2;
  }
  if (/\bauth(entication|orization)?\s+(check|verify|failed|required)\b/i.test(pl)) {
    score += 2;
  }
  if (/\beligibility\b/i.test(pl) && /\b(check|verify|valid|rul)/i.test(pl)) {
    score += 2;
  }
  if (/\bsecuritycontextholder\b/i.test(pl) && /\b(request|token|authoriz|authentic)/i.test(pl)) {
    score += 2;
  }
  if (
    /\bdoFilterInternal\s*\(/i.test(pl) ||
    (/\bdoFilter\s*\(/i.test(pl) && /\b(filterchain|servletrequest|httpservletrequest)\b/i.test(pl))
  ) {
    if (/\b(secur|auth|jwt|token|bearer|authentication|authorization)\b/i.test(pl)) {
      score += 3;
    }
  }

  let weak = 0;
  if (/\bauthorization\s+header\b/i.test(pl)) {
    weak += 1;
  }
  if (/\bbearer\s+token\b/i.test(pl)) {
    weak += 1;
  }
  if (/\bvalidate\b/i.test(pl) && !/\bvalidate[a-z0-9_]*\s*\(/i.test(pl)) {
    weak += 1;
  }
  if (/\bauthorization\b/i.test(pl) && !/(constraint|validator|preauthorize|postauthorize|securitycontext)/i.test(pl)) {
    weak += 1;
  }
  score += Math.min(weak, 2);

  if (/\w*Util\.(java|ts|kt)$/i.test(file) && !/validator|filter|interceptor|decoder/i.test(baseLower)) {
    score = Math.min(score, 4);
  }

  return score;
}

function supportingPathOverridesToCore(hit: SemanticSearchHit, tokens: string[]): boolean {
  if (!isServiceLike(hit)) {
    return false;
  }
  const norm = normalizePath(hit);
  if (!pathContainsDomainToken(norm, tokens) && !filenameContainsDomainToken(norm, tokens)) {
    return false;
  }
  return isServiceFilename(hit);
}

function isCoreWorkflowService(hit: SemanticSearchHit, tokens: string[]): boolean {
  if (!isServiceLike(hit)) {
    return false;
  }
  const norm = normalizePath(hit);
  if (isSupportingInfrastructurePath(hit) && !supportingPathOverridesToCore(hit, tokens)) {
    return false;
  }
  if (!tokens.length) {
    return isServiceFilename(hit) || hit.moduleType === "service";
  }
  if (pathContainsDomainToken(norm, tokens) || filenameContainsDomainToken(norm, tokens)) {
    return true;
  }
  return hit.moduleType === "service" && isServiceFilename(hit);
}

type ArchitectureBucket = "controllers" | "validations" | "repositories" | "services" | "supportingComponents";

interface RawClassification {
  bucket: ArchitectureBucket;
  reason: string;
  validationScore: number;
}

function classifyHit(hit: SemanticSearchHit, tokens: string[]): RawClassification {
  const validationScore = computeValidationScore(hit);

  if (isControllerSignal(hit)) {
    return { bucket: "controllers", reason: "controller_signal", validationScore };
  }

  if (isRepositoryArchitectureHit(hit)) {
    return { bucket: "repositories", reason: "repository_signal", validationScore };
  }

  if (validationScore >= VALIDATION_SCORE_THRESHOLD) {
    return { bucket: "validations", reason: `validation_score_${validationScore}`, validationScore };
  }

  const norm = normalizePath(hit);

  if (isSupportingInfrastructurePath(hit) && !supportingPathOverridesToCore(hit, tokens)) {
    return { bucket: "supportingComponents", reason: "supporting_infrastructure_path", validationScore };
  }

  if (
    hit.moduleType === "auth" &&
    isServiceLike(hit) &&
    !pathContainsDomainToken(norm, tokens) &&
    !filenameContainsDomainToken(norm, tokens)
  ) {
    return { bucket: "supportingComponents", reason: "auth_module_service_without_domain_artifact", validationScore };
  }

  if (isServiceLike(hit)) {
    if (isCoreWorkflowService(hit, tokens)) {
      return { bucket: "services", reason: "core_workflow_service", validationScore };
    }
    return { bucket: "services", reason: "service_fallback", validationScore };
  }

  if (hit.moduleType === "auth" || hit.moduleType === "fhir" || hit.moduleType === "utility" || hit.moduleType === "config") {
    return { bucket: "supportingComponents", reason: `moduleType_${hit.moduleType}`, validationScore };
  }

  return { bucket: "supportingComponents", reason: "supporting_fallback", validationScore };
}

/**
 * Down-rank obvious cross-domain neighbors using domain tokens only (retrieval unchanged).
 */
function applyDomainAlignmentAdjustment(
  hit: SemanticSearchHit,
  tokens: string[],
  raw: RawClassification,
  groupingDebug: boolean,
): RawClassification {
  if (!tokens.length) {
    return raw;
  }
  if (raw.bucket === "controllers") {
    return raw;
  }

  const aligned = hasDomainAlignment(hit, tokens);

  if (raw.bucket === "validations") {
    if (raw.validationScore >= VALIDATION_STRONG_SCORE_FOR_DOMAIN) {
      return raw;
    }
    if (!aligned) {
      return {
        bucket: "supportingComponents",
        reason: groupingDebug
          ? `weak_domain_alignment_penalty;was:${raw.reason};score:${raw.validationScore}`
          : "weak_domain_alignment_penalty",
        validationScore: raw.validationScore,
      };
    }
    return raw;
  }

  if (raw.bucket === "services" || raw.bucket === "repositories") {
    if (!aligned) {
      return {
        bucket: "supportingComponents",
        reason: groupingDebug
          ? `weak_domain_alignment_penalty;was:${raw.reason}`
          : "weak_domain_alignment_penalty",
        validationScore: raw.validationScore,
      };
    }
    return raw;
  }

  return raw;
}

function finalGroupingReason(raw: RawClassification, groupingDebug: boolean): string | undefined {
  if (!groupingDebug) {
    return undefined;
  }
  return raw.reason;
}

/** Backward-compatible predicate: validation bucket eligibility via {@link computeValidationScore}. */
export function isStrongValidationEvidence(hit: SemanticSearchHit): boolean {
  return computeValidationScore(hit) >= VALIDATION_SCORE_THRESHOLD;
}

/**
 * Groups reranked hits into architecture sections using `moduleType`, path/preview heuristics, and `chunkType`.
 * Priority: controller → repository → validation (scored) → supporting path → auth/service rules → supporting.
 * Preserves input order within each bucket.
 */
export function groupArchitectureHits(
  hits: SemanticSearchHit[],
  options: GroupArchitectureOptions = {},
): GroupArchitectureHitsResult {
  const { domainHint, groupingDebug } = options;
  const tokens = domainTokensFromHint(domainHint);

  const controllers: ArchitectureEvidenceEntry[] = [];
  const services: ArchitectureEvidenceEntry[] = [];
  const repositories: ArchitectureEvidenceEntry[] = [];
  const validations: ArchitectureEvidenceEntry[] = [];
  const supportingComponents: ArchitectureEvidenceEntry[] = [];

  const suppressed: GroupingDebugSuppressedEntry[] = [];
  let omittedLowSignalCount = 0;

  for (const hit of hits) {
    if (isLowSignalArchitectureChunk(hit)) {
      omittedLowSignalCount += 1;
      if (groupingDebug) {
        const r = computeLowSignalSuppressReason(hit);
        suppressed.push({
          chunkId: hit.chunkId,
          filepath: hit.filepath,
          suppressionReason: r ?? "low_signal_unknown",
        });
      }
      continue;
    }

    const raw = classifyHit(hit, tokens);
    const adjusted = applyDomainAlignmentAdjustment(hit, tokens, raw, groupingDebug === true);
    const entry = toEntry(hit, finalGroupingReason(adjusted, groupingDebug === true));

    switch (adjusted.bucket) {
      case "controllers":
        controllers.push(entry);
        break;
      case "validations":
        validations.push(entry);
        break;
      case "repositories":
        repositories.push(entry);
        break;
      case "services":
        services.push(entry);
        break;
      default:
        supportingComponents.push(entry);
    }
  }

  const result: GroupArchitectureHitsResult = {
    controllers,
    services,
    repositories,
    validations,
    supportingComponents,
    omittedLowSignalCount,
  };

  if (groupingDebug) {
    result.groupingDebug = { suppressed };
  }

  return result;
}
