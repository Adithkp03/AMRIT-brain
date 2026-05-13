#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerSemanticSearchTool } from "./tools/semanticSearchTool.js";

const server = new McpServer({
  name: "amrit-brain",
  version: "0.1.0",
});

registerSemanticSearchTool(server);

const transport = new StdioServerTransport();
await server.connect(transport);
