#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerExplainArchitectureTool } from "./tools/explainArchitectureTool.js";
import { registerFindEndpointsTool } from "./tools/findEndpointsTool.js";
import { registerSemanticSearchTool } from "./tools/semanticSearchTool.js";
import { registerTraceWorkflowTool } from "./tools/traceWorkflowTool.js";

const server = new McpServer({
  name: "amrit-brain",
  version: "0.1.0",
});

registerSemanticSearchTool(server);
registerExplainArchitectureTool(server);
registerTraceWorkflowTool(server);
registerFindEndpointsTool(server);

const transport = new StdioServerTransport();
await server.connect(transport);
