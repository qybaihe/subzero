#!/usr/bin/env node
import { startStdioServer } from "@subzero/mcp";

startStdioServer().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`subzero-kimi failed to start: ${message}\n`);
  process.exit(1);
});
