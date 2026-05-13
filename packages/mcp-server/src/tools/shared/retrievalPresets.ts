import type { SemanticSearchRequest } from "@amrit-brain/vector-search";

/** Default module bias for architecture-oriented tools (OR semantics in Chroma). */
const ARCHITECTURE_MODULE_BIAS: NonNullable<SemanticSearchRequest["moduleFilter"]> = [
  "controller",
  "service",
  "auth",
  "fhir",
  "utility",
];

/**
 * Baseline retrieval settings for architecture evidence tools.
 * Callers merge overrides (topK, moduleFilter, rerank, repoName) for per-tool behavior.
 */
export const ARCHITECTURE_PRESET: Readonly<
  Pick<SemanticSearchRequest, "rerank" | "topK" | "previewChars" | "moduleFilter">
> = {
  rerank: true,
  topK: 11,
  previewChars: 420,
  moduleFilter: [...ARCHITECTURE_MODULE_BIAS],
};

export interface ArchitectureRetrievalOverrides {
  topK?: number;
  moduleFilter?: SemanticSearchRequest["moduleFilter"];
  rerank?: boolean;
  repoName?: string;
}

/**
 * Builds a {@link SemanticSearchRequest} for `searchSemanticCodebase` via the MCP adapter.
 */
export function buildArchitectureSearchRequest(
  expandedQuery: string,
  overrides: ArchitectureRetrievalOverrides = {},
): SemanticSearchRequest {
  const { topK, moduleFilter, rerank, repoName } = overrides;
  return {
    query: expandedQuery,
    topK: topK ?? ARCHITECTURE_PRESET.topK,
    rerank: rerank ?? ARCHITECTURE_PRESET.rerank,
    moduleFilter: moduleFilter ?? ARCHITECTURE_PRESET.moduleFilter,
    previewChars: ARCHITECTURE_PRESET.previewChars,
    repoName,
  };
}

/** Broader module bias for workflow tracing (orchestration + persistence + config). */
const WORKFLOW_MODULE_BIAS: NonNullable<SemanticSearchRequest["moduleFilter"]> = [
  "controller",
  "service",
  "auth",
  "fhir",
  "utility",
  "config",
  "other",
];

export const WORKFLOW_PRESET: Readonly<
  Pick<SemanticSearchRequest, "rerank" | "topK" | "previewChars" | "moduleFilter">
> = {
  rerank: true,
  topK: 16,
  previewChars: 480,
  moduleFilter: [...WORKFLOW_MODULE_BIAS],
};

export interface WorkflowRetrievalOverrides {
  topK?: number;
  moduleFilter?: SemanticSearchRequest["moduleFilter"];
  rerank?: boolean;
  repoName?: string;
}

export function buildWorkflowSearchRequest(
  expandedQuery: string,
  overrides: WorkflowRetrievalOverrides = {},
): SemanticSearchRequest {
  const { topK, moduleFilter, rerank, repoName } = overrides;
  return {
    query: expandedQuery,
    topK: topK ?? WORKFLOW_PRESET.topK,
    rerank: rerank ?? WORKFLOW_PRESET.rerank,
    moduleFilter: moduleFilter ?? WORKFLOW_PRESET.moduleFilter,
    previewChars: WORKFLOW_PRESET.previewChars,
    repoName,
  };
}

/** Default: controller-only for route mapping chunks; longer previews for annotations. */
const ENDPOINT_MODULE_DEFAULT: NonNullable<SemanticSearchRequest["moduleFilter"]> = ["controller"];

export const ENDPOINT_PRESET: Readonly<
  Pick<SemanticSearchRequest, "rerank" | "topK" | "previewChars" | "moduleFilter">
> = {
  rerank: true,
  topK: 12,
  previewChars: 520,
  moduleFilter: [...ENDPOINT_MODULE_DEFAULT],
};

export interface EndpointDiscoveryOverrides {
  topK?: number;
  moduleFilter?: SemanticSearchRequest["moduleFilter"];
  rerank?: boolean;
  repoName?: string;
}

export function buildEndpointDiscoveryRequest(
  expandedQuery: string,
  overrides: EndpointDiscoveryOverrides = {},
): SemanticSearchRequest {
  const { topK, moduleFilter, rerank, repoName } = overrides;
  return {
    query: expandedQuery,
    topK: topK ?? ENDPOINT_PRESET.topK,
    rerank: rerank ?? ENDPOINT_PRESET.rerank,
    moduleFilter: moduleFilter ?? ENDPOINT_PRESET.moduleFilter,
    previewChars: ENDPOINT_PRESET.previewChars,
    repoName,
  };
}
