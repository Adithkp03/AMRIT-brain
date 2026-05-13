import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeSemanticSearch } from "../adapters/retrievalAdapter.js";
import { withMcpTimingSync } from "../mcpTiming.js";
import {
  traceWorkflowInputSchema,
  traceWorkflowToolInputShape,
} from "../schemas/toolSchemas.js";
import { expandWorkflowQuery } from "./shared/queryExpansion.js";
import { buildWorkflowSearchRequest } from "./shared/retrievalPresets.js";
import { groupArchitectureHits } from "./shared/resultGrouping.js";
import {
  buildWorkflowGraphFromGrouped,
  inferWorkflowRelationships,
  synthesizeWorkflowPaths,
} from "./shared/workflowInference.js";

export function registerTraceWorkflowTool(server: McpServer): void {
  server.registerTool(
    "trace_workflow",
    {
      title: "Workflow trace (retrieval-first)",
      description:
        "Semantic workflow reconstruction: same retrieval path as today (executeSemanticSearch), then grouped workflow graph, aggregated preview-based relationship evidence with confidence, and synthesized workflowPaths (greedy chains, not a full graph engine).",
      inputSchema: traceWorkflowToolInputShape,
    },
    async (args) => {
      const parsed = traceWorkflowInputSchema.safeParse(args);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
        return {
          isError: true,
          content: [{ type: "text", text: `Invalid trace_workflow input: ${msg}` }],
        };
      }

      const { workflow, topK, moduleFilter, rerank, repoName, groupingDebug } = parsed.data;
      const expandedRetrievalQuery = expandWorkflowQuery(workflow);
      if (!expandedRetrievalQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid trace_workflow input: workflow is empty" }],
        };
      }

      const request = buildWorkflowSearchRequest(expandedRetrievalQuery, {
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
                    tool: "trace_workflow" as const,
                    workflow: workflow.trim(),
                    expandedRetrievalQuery,
                    message:
                      "Workflow retrieval returned no chunks. Verify AMRIT_CHROMADB_PATH, collection, and index coverage.",
                    hitCount: 0,
                    workflowGraph: {
                      entrypoints: [],
                      services: [],
                      validations: [],
                      repositories: [],
                      supportingComponents: [],
                    },
                    relationships: [],
                    workflowPaths: [],
                    omittedLowSignalCount: 0,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        const grouped = groupArchitectureHits(hits, {
          domainHint: workflow.trim(),
          groupingDebug: groupingDebug === true,
        });
        const { workflowGraph, relationships, workflowPaths, relationshipInferenceDiagnostics } = withMcpTimingSync(
          "workflow_graph_inference",
          () => {
            const wg = buildWorkflowGraphFromGrouped(grouped);
            const inferred = inferWorkflowRelationships(wg, { diagnostics: groupingDebug === true });
            const paths = synthesizeWorkflowPaths(wg, inferred.edges);
            return {
              workflowGraph: wg,
              relationships: inferred.edges,
              workflowPaths: paths,
              relationshipInferenceDiagnostics: inferred.diagnostics,
            };
          },
        );

        const payload = {
          tool: "trace_workflow" as const,
          workflow: workflow.trim(),
          expandedRetrievalQuery,
          retrieval: {
            topK: request.topK ?? 16,
            rerank: request.rerank !== false,
            moduleFilter: request.moduleFilter,
            repoName: request.repoName,
          },
          hitCount: hits.length,
          workflowGraph,
          relationships,
          workflowPaths,
          omittedLowSignalCount: grouped.omittedLowSignalCount,
          ...(grouped.groupingDebug ? { groupingDebug: grouped.groupingDebug } : {}),
          ...(groupingDebug === true && relationshipInferenceDiagnostics
            ? { relationshipInferenceDiagnostics }
            : {}),
        };

        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          isError: true,
          content: [{ type: "text", text: `trace_workflow failed: ${msg}` }],
        };
      }
    },
  );
}
