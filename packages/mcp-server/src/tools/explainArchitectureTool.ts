import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeSemanticSearch } from "../adapters/retrievalAdapter.js";
import {
  explainArchitectureInputSchema,
  explainArchitectureToolInputShape,
} from "../schemas/toolSchemas.js";
import { expandArchitectureQuery } from "./shared/queryExpansion.js";
import { buildArchitectureSearchRequest } from "./shared/retrievalPresets.js";
import { groupArchitectureHits } from "./shared/resultGrouping.js";

export function registerExplainArchitectureTool(server: McpServer): void {
  server.registerTool(
    "explain_architecture",
    {
      title: "Architecture evidence retrieval",
      description:
        "Retrieval-first, deterministic engineering context for a domain or workflow (controllers, services, repositories, validation, supporting components). Uses the same vector index as semantic_search—returns grouped chunk evidence with previews, not generated architecture prose. Optional `groupingDebug: true` adds per-chunk `groupingReason` and suppression diagnostics for tuning.",
      inputSchema: explainArchitectureToolInputShape,
    },
    async (args) => {
      const parsed = explainArchitectureInputSchema.safeParse(args);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
        return {
          isError: true,
          content: [{ type: "text", text: `Invalid explain_architecture input: ${msg}` }],
        };
      }

      const { domain, topK, moduleFilter, rerank, repoName, groupingDebug } = parsed.data;
      const expandedRetrievalQuery = expandArchitectureQuery(domain);
      if (!expandedRetrievalQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid explain_architecture input: domain is empty" }],
        };
      }

      const request = buildArchitectureSearchRequest(expandedRetrievalQuery, {
        topK,
        moduleFilter,
        rerank,
        repoName,
      });

      try {
        const { hits } = await executeSemanticSearch(request);
        const grouped = groupArchitectureHits(hits, {
          domainHint: domain.trim(),
          groupingDebug: groupingDebug === true,
        });

        const payload = {
          tool: "explain_architecture" as const,
          domain: domain.trim(),
          expandedRetrievalQuery,
          retrieval: {
            topK: request.topK ?? 11,
            rerank: request.rerank !== false,
            moduleFilter: request.moduleFilter,
            repoName: request.repoName,
          },
          hitCount: hits.length,
          controllers: grouped.controllers,
          services: grouped.services,
          repositories: grouped.repositories,
          validations: grouped.validations,
          supportingComponents: grouped.supportingComponents,
          omittedLowSignalCount: grouped.omittedLowSignalCount,
          ...(grouped.groupingDebug ? { groupingDebug: grouped.groupingDebug } : {}),
        };

        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          isError: true,
          content: [{ type: "text", text: `explain_architecture failed: ${msg}` }],
        };
      }
    },
  );
}
