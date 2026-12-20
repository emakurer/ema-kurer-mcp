#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createEmaMcpServer } from "../mcp-server.js";

async function main() {
  const server = createEmaMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error starting EMA Kurer MCP server:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
