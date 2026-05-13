import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeSemanticSearch } from "../adapters/retrievalAdapter.js";
import { mcpTimingEnabled, withMcpTimingSync } from "../mcpTiming.js";
import {
  findEndpointsInputSchema,
  findEndpointsToolInputShape,
} from "../schemas/toolSchemas.js";
import { expandArchitectureQuery } from "./shared/queryExpansion.js";
import { buildEndpointDiscoveryRequest } from "./shared/retrievalPresets.js";
import {
  buildControllerPreviewMap,
  buildEndpointWorkflowHints,
  mergeEndpointsFromHits,
} from "./shared/endpointHeuristics.js";
import { groupArchitectureHits } from "./shared/resultGrouping.js";
import {
  buildWorkflowGraphFromGrouped,
  inferWorkflowRelationships,
  type WorkflowRelationshipEdge,
} from "./shared/workflowInference.js";

export function registerFindEndpointsTool(server: McpServer): void {
  server.registerTool(
    "find_endpoints",
    {
      title: "HTTP endpoint discovery (preview heuristics)",
      description:
        "Retrieval-first: expands the domain query, runs the same semantic search stack as other tools (controller-biased preset), then extracts Spring @*Mapping routes from chunk previews—no AST. Optional workflow hints reuse architecture grouping and relationship inference on the same hit set.",
      inputSchema: findEndpointsToolInputShape,
    },
    async (args) => {
      const parsed = findEndpointsInputSchema.safeParse(args);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
        return {
          isError: true,
          content: [{ type: "text", text: `Invalid find_endpoints input: ${msg}` }],
        };
      }

      const { domain, topK, rerank, repoName, moduleFilter, includeWorkflowHints, groupingDebug } = parsed.data;
      const extractionDiagnostics = groupingDebug === true || mcpTimingEnabled();
      const expandedRetrievalQuery = expandArchitectureQuery(domain);
      if (!expandedRetrievalQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid find_endpoints input: domain is empty" }],
        };
      }

      const request = buildEndpointDiscoveryRequest(expandedRetrievalQuery, {
        topK,
        moduleFilter,
        rerank,
        repoName,
      });

      try {
        const { hits } = await executeSemanticSearch(request);

        if (hits.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    tool: "find_endpoints" as const,
                    domain: domain.trim(),
                    expandedRetrievalQuery,
                    retrieval: {
                      topK: request.topK ?? 12,
                      rerank: request.rerank !== false,
                      moduleFilter: request.moduleFilter,
                      repoName: request.repoName,
                    },
                    hitCount: 0,
                    message:
                      "No indexed chunks matched this query. Verify AMRIT_CHROMADB_PATH, collection name, and that `amrit-brain index` has been run for this repository.",
                    endpoints: [],
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        let graph: ReturnType<typeof buildWorkflowGraphFromGrouped> | undefined;
        let relationships: WorkflowRelationshipEdge[] | undefined;
        if (includeWorkflowHints) {
          const grouped = groupArchitectureHits(hits, { domainHint: domain.trim(), groupingDebug: false });
          graph = buildWorkflowGraphFromGrouped(grouped);
          relationships = withMcpTimingSync("endpoint_workflow_inference", () => inferWorkflowRelationships(graph!).edges);
        }

        const mergeResult = withMcpTimingSync("endpoint_extraction", () =>
          mergeEndpointsFromHits(hits, { diagnostics: extractionDiagnostics }),
        );
        const endpointsRaw = mergeResult.endpoints;
        const previewByController = buildControllerPreviewMap(hits);

        const endpoints = endpointsRaw.map((e) => {
          const workflowHints = includeWorkflowHints && graph
            ? buildEndpointWorkflowHints(
                previewByController.get(e.controller) ?? "",
                e.controller,
                graph,
                relationships,
              )
            : [];
          return {
            controller: e.controller,
            httpMethod: e.httpMethod,
            route: e.route,
            handlerMethod: e.handlerMethod,
            ...(includeWorkflowHints ? { workflowHints } : {}),
          };
        });

        const payload = {
          tool: "find_endpoints" as const,
          domain: domain.trim(),
          expandedRetrievalQuery,
          retrieval: {
            topK: request.topK ?? 12,
            rerank: request.rerank !== false,
            moduleFilter: request.moduleFilter,
            repoName: request.repoName,
          },
          hitCount: hits.length,
          endpointCount: endpoints.length,
          endpoints,
          ...(extractionDiagnostics && mergeResult.diagnostics
            ? { endpointExtractionDiagnostics: mergeResult.diagnostics }
            : {}),
          ...(endpoints.length === 0 && hits.length > 0
            ? {
                message:
                  "No Spring @*Mapping patterns were detected in retrieved controller previews. Try increasing topK, broadening moduleFilter, or confirming controller chunks include mapping annotations.",
              }
            : {}),
        };

        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          isError: true,
          content: [{ type: "text", text: `find_endpoints failed: ${msg}` }],
        };
      }
    },
  );
}
