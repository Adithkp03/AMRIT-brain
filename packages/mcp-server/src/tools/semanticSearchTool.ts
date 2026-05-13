import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeSemanticSearch } from "../adapters/retrievalAdapter.js";
import { formatSemanticSearchResult } from "../formatting/resultFormatter.js";
import {
  semanticSearchInputSchema,
  semanticSearchToolInputShape,
} from "../schemas/toolSchemas.js";

export function registerSemanticSearchTool(server: McpServer): void {
  server.registerTool(
    "semantic_search",
    {
      title: "Semantic codebase search",
      description:
        "Search the indexed AMRIT repository using local semantic similarity (MiniLM + Chroma + metadata reranking). Returns chunk metadata and short previews—not full file contents.",
      inputSchema: semanticSearchToolInputShape,
    },
    async (args) => {
      const parsed = semanticSearchInputSchema.safeParse(args);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
        return {
          isError: true,
          content: [{ type: "text", text: `Invalid semantic_search input: ${msg}` }],
        };
      }

      const { query, topK, moduleFilter, rerank, repoName } = parsed.data;
      const k = topK ?? 8;

      try {
        const { hits } = await executeSemanticSearch({
          query,
          topK: k,
          moduleFilter,
          rerank,
          repoName,
        });
        const text = formatSemanticSearchResult({
          query,
          topK: k,
          rerank: rerank !== false,
          hitCount: hits.length,
          hits,
        });
        return { content: [{ type: "text", text }] };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          isError: true,
          content: [{ type: "text", text: `semantic_search failed: ${msg}` }],
        };
      }
    },
  );
}
