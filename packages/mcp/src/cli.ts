#!/usr/bin/env node
import { startStdioServer } from "./index.js";

startStdioServer().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`subzero-mcp failed to start: ${message}\n`);
  process.exit(1);
});
