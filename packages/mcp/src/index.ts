import { pathToFileURL } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createSubzeroMcpServer } from "./server.js";
import type { SubzeroMcpOptions } from "./server.js";

export * from "./bash.js";
export * from "./config.js";
export * from "./http.js";
export * from "./providers/index.js";
export * from "./server.js";
export * from "./sse.js";

export async function startStdioServer(options: SubzeroMcpOptions = {}): Promise<McpServer> {
  const server = createSubzeroMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = (): void => {
    void server.close().finally(() => {
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  startStdioServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`subzero-mcp failed to start: ${message}\n`);
    process.exit(1);
  });
}
