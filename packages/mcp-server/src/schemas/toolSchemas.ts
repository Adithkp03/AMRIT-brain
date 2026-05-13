import { z } from "zod";

export const moduleTypeSchema = z.enum([
  "controller",
  "service",
  "auth",
  "fhir",
  "config",
  "utility",
  "other",
]);

export const semanticSearchInputSchema = z.object({
  query: z.string().min(1, "query must be a non-empty string"),
  topK: z.number().int().min(1).max(50).optional(),
  moduleFilter: z.array(moduleTypeSchema).min(1).optional(),
  rerank: z.boolean().optional(),
  repoName: z.string().min(1).optional(),
});

export type SemanticSearchToolInput = z.infer<typeof semanticSearchInputSchema>;

/** Shape for `McpServer.registerTool` `inputSchema` (Zod raw shape). */
export const semanticSearchToolInputShape = semanticSearchInputSchema.shape;

export const explainArchitectureInputSchema = z.object({
  domain: z.string().min(1, "domain must be a non-empty string").max(200),
  topK: z.number().int().min(1).max(50).optional(),
  moduleFilter: z.array(moduleTypeSchema).min(1).optional(),
  rerank: z.boolean().optional(),
  repoName: z.string().min(1).optional(),
  /** When true, each grouped hit includes `groupingReason`; suppressed chunks are listed under `groupingDebug`. */
  groupingDebug: z.boolean().optional(),
});

export type ExplainArchitectureToolInput = z.infer<typeof explainArchitectureInputSchema>;

export const explainArchitectureToolInputShape = explainArchitectureInputSchema.shape;

export const traceWorkflowInputSchema = z.object({
  workflow: z.string().min(1, "workflow must be a non-empty string").max(200),
  topK: z.number().int().min(1).max(50).optional(),
  moduleFilter: z.array(moduleTypeSchema).min(1).optional(),
  rerank: z.boolean().optional(),
  repoName: z.string().min(1).optional(),
  groupingDebug: z.boolean().optional(),
});

export type TraceWorkflowToolInput = z.infer<typeof traceWorkflowInputSchema>;

export const traceWorkflowToolInputShape = traceWorkflowInputSchema.shape;

export const findEndpointsInputSchema = z.object({
  domain: z.string().min(1, "domain must be a non-empty string").max(200),
  topK: z.number().int().min(1).max(50).optional(),
  rerank: z.boolean().optional(),
  repoName: z.string().min(1).optional(),
  moduleFilter: z.array(moduleTypeSchema).min(1).optional(),
  /** When true (default), attach lightweight hints from architecture grouping + relationship inference. */
  includeWorkflowHints: z.boolean().optional().default(true),
  /** When true (or when `AMRIT_MCP_TIMING=1`), response includes `endpointExtractionDiagnostics`. */
  groupingDebug: z.boolean().optional(),
});

export type FindEndpointsToolInput = z.infer<typeof findEndpointsInputSchema>;

export const findEndpointsToolInputShape = findEndpointsInputSchema.shape;
