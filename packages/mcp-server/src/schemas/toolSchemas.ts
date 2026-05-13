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
