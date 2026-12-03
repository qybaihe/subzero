#!/usr/bin/env node
import { createInterface } from "node:readline";
import { z } from "zod";
import { parseWorkdir } from "./config.js";
import type { Workdir } from "./config.js";
import { runDelegate } from "./delegate.js";
import {
  createLineWriter,
  parseIncomingLine,
  RPC_INTERNAL_ERROR,
  RPC_INVALID_PARAMS,
  RPC_METHOD_NOT_FOUND,
} from "./rpc.js";
import type { JsonRpcError, JsonRpcId } from "./rpc.js";

const SERVER_VERSION = "0.1.0";
const LEGACY_PROTOCOL_VERSION = "2025-06-18";
const SUPPORTED_PROTOCOL_VERSIONS = new Set([LEGACY_PROTOCOL_VERSION, "2025-03-26", "2024-11-05"]);

const DELEGATE_TOOL = {
  name: "delegate",
  description:
    "Delegate a self-contained coding, exploration, or verification task to a Subzero FreeHand-style subagent. Runs @subzero/core in an isolated loop with a single bash tool sandboxed by `codex sandbox --permission-profile :workspace`, model-editable transcript.json context, and a final [harness] meter line.",
  inputSchema: {
    type: "object",
    properties: {
      task: {
        type: "string",
        minLength: 1,
        description:
          "Self-contained task brief: goal, relevant file paths and context, boundaries, verification commands, and expected handoff summary.",
      },
      workdir: {
        type: "string",
        description: "Absolute path to the workspace directory. Defaults to the MCP server's working directory.",
      },
      model: {
        type: "string",
        description: "Optional model ID or provider/model override (e.g. gpt-5.1 or anthropic/claude-sonnet-4-5).",
      },
      max_turns: {
        type: "integer",
        minimum: 1,
        maximum: 100_000,
        description: "Optional maximum number of model turns.",
      },
      max_cost_usd: {
        type: "number",
        exclusiveMinimum: 0,
        description: "Optional maximum cost in USD (enforced when model pricing is known).",
      },
    },
    required: ["task"],
    additionalProperties: false,
  },
} as const;

const CallToolParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.unknown().optional(),
});

const CancelledParamsSchema = z.object({
  requestId: z.union([z.string(), z.number().int()]),
});

function negotiateProtocolVersion(params: Record<string, unknown> | undefined): string {
  const requested = z.string().safeParse(params?.protocolVersion);
  return requested.success && SUPPORTED_PROTOCOL_VERSIONS.has(requested.data) ? requested.data : LEGACY_PROTOCOL_VERSION;
}

function logDiagnostic(message: string, error?: unknown): void {
  if (process.env.SUBZERO_DEBUG !== "1") {
    return;
  }
  const detail = error instanceof Error ? error.message : error === undefined ? "" : String(error);
  process.stderr.write(`[subzero-mcp] ${message}${detail.length > 0 ? `: ${detail}` : ""}\n`);
}

export function startMcpServer(defaultWorkdir: Workdir): () => Promise<void> {
  const writer = createLineWriter((chunk) => process.stdout.write(chunk));
  const activeCalls = new Map<JsonRpcId, AbortController>();
  const inFlight = new Set<Promise<void>>();
  let shuttingDown = false;

  const handleRequest = async (
    id: JsonRpcId,
    method: string,
    params: Record<string, unknown> | undefined,
  ): Promise<unknown> => {
    switch (method) {
      case "initialize":
        return {
          protocolVersion: negotiateProtocolVersion(params),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "subzero", version: SERVER_VERSION },
        };
      case "ping":
        return {};
      case "tools/list":
        return { tools: [DELEGATE_TOOL] };
      case "tools/call": {
        const parsed = CallToolParamsSchema.safeParse(params ?? {});
        if (!parsed.success) {
          throw { code: RPC_INVALID_PARAMS, message: "Invalid tools/call parameters" } satisfies JsonRpcError;
        }
        if (parsed.data.name !== DELEGATE_TOOL.name) {
          throw { code: RPC_INVALID_PARAMS, message: `Unknown tool: ${parsed.data.name}` } satisfies JsonRpcError;
        }
        const controller = new AbortController();
        activeCalls.set(id, controller);
        try {
          return await runDelegate({
            rawArguments: parsed.data.arguments,
            defaultWorkdir,
            signal: controller.signal,
          });
        } finally {
          activeCalls.delete(id);
        }
      }
      default:
        throw { code: RPC_METHOD_NOT_FOUND, message: `Method not found: ${method}` } satisfies JsonRpcError;
    }
  };

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    for (const controller of activeCalls.values()) {
      controller.abort();
    }
    await Promise.allSettled([...inFlight]);
  };

  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      return;
    }
    const parsed = parseIncomingLine(trimmed);
    if ("error" in parsed) {
      writer.send(null, { error: parsed.error });
      return;
    }
    const { message } = parsed;

    if (message.method === "notifications/cancelled") {
      const cancelled = CancelledParamsSchema.safeParse(message.params ?? {});
      if (cancelled.success) {
        activeCalls.get(cancelled.data.requestId)?.abort();
      }
      return;
    }
    if (message.id === undefined) {
      return;
    }

    const id = message.id;
    const task = handleRequest(id, message.method, message.params)
      .then((result) => {
        if (!shuttingDown) {
          writer.send(id, { result });
        }
      })
      .catch((error: unknown) => {
        if (shuttingDown) {
          return;
        }
        const rpcError = z
          .object({ code: z.number().int(), message: z.string() })
          .safeParse(error);
        if (rpcError.success) {
          writer.send(id, { error: rpcError.data });
        } else {
          logDiagnostic(`request ${String(id)} (${message.method}) failed`, error);
          writer.send(id, {
            error: {
              code: RPC_INTERNAL_ERROR,
              message: error instanceof Error ? error.message : "Internal error",
            },
          });
        }
      })
      .finally(() => {
        inFlight.delete(task);
      });
    inFlight.add(task);
  });

  const onSignal = (): void => {
    void shutdown().finally(() => process.exit(0));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  rl.on("close", () => {
    void shutdown().finally(() => {
      process.exit(0);
    });
  });

  return shutdown;
}

startMcpServer(parseWorkdir(process.cwd()));
