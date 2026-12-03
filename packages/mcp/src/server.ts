import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { formatMeter, runSubzero } from "@subzero/core";
import type { MeterSnapshot, SubzeroHost, SubzeroPolicy, SubzeroResult } from "@subzero/core";
import { z } from "zod";
import { createExecBash } from "./bash.js";
import { parseEnvConfig, resolveModelConfig } from "./config.js";
import type { EnvConfig, ResolvedModelConfig } from "./config.js";
import type { FetchLike } from "./http.js";
import { createCallModel } from "./providers/index.js";

export const MCP_SERVER_NAME = "subzero";
export const MCP_SERVER_VERSION = "0.1.0";

export const DelegateInputSchema = z.object({
  task: z.string().trim().min(1).describe("Self-contained task brief for the FreeHand-style subagent"),
  workdir: z
    .string()
    .min(1)
    .optional()
    .describe("Working directory for bash commands (defaults to the MCP server working directory)"),
  model: z.string().min(1).optional().describe("Model override (defaults to SUBZERO_MODEL)"),
  max_turns: z.number().int().min(1).max(10_000).optional().describe("Maximum model turns before stopping"),
  max_cost_usd: z.number().positive().max(100_000).optional().describe("Maximum spend in USD before stopping"),
});

export type DelegateInput = z.infer<typeof DelegateInputSchema>;

export interface SubzeroMcpOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
  readonly fetchImpl?: FetchLike;
  readonly resolveModel?: (modelOverride: string | undefined, env: EnvConfig) => ResolvedModelConfig;
  readonly createExecBash?: (workdir: string, env: EnvConfig) => SubzeroHost["execBash"];
  readonly sessionDirFor?: (workdir: string) => string;
  readonly policy?: SubzeroPolicy;
  readonly formatOutcome?: (
    result: SubzeroResult,
    lastMeter: MeterSnapshot | undefined,
  ) => { readonly text: string; readonly isError: boolean };
}

export function sessionRootDir(): string {
  return join(tmpdir(), "subzero-mcp");
}

export function formatDelegateResult(result: SubzeroResult, contextWindow?: number): string {
  const usage = result.usage;
  const snapshot: MeterSnapshot = {
    turn: usage.turns,
    contextTokens: usage.inputTokens,
    ...(contextWindow === undefined ? {} : { contextWindow }),
    inputTokens: usage.inputTokens,
    cachedInputTokens: usage.cachedInputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.costUsd === undefined ? {} : { costUsd: usage.costUsd }),
    elapsedMs: usage.elapsedMs,
    contextEdits: usage.contextEdits,
    tokensSinceLastEdit: 0,
  };
  return [
    result.summary,
    "",
    `status: ${result.status} | turns: ${usage.turns} | tool_calls: ${usage.toolCalls} | context_edits: ${usage.contextEdits} | transcript: ${result.transcriptPath}`,
    formatMeter(snapshot),
  ].join("\n");
}

function defaultFormatOutcome(
  result: SubzeroResult,
  lastMeterLine: string | undefined,
  contextWindow?: number,
): { readonly text: string; readonly isError: boolean } {
  const text =
    lastMeterLine === undefined
      ? formatDelegateResult(result, contextWindow)
      : [
          result.summary,
          "",
          `status: ${result.status} | turns: ${result.usage.turns} | tool_calls: ${result.usage.toolCalls} | context_edits: ${result.usage.contextEdits} | transcript: ${result.transcriptPath}`,
          lastMeterLine,
        ].join("\n");
  return {
    text,
    isError: result.status === "error" || result.status === "aborted",
  };
}

export async function runDelegate(
  input: DelegateInput,
  signal: AbortSignal,
  options: SubzeroMcpOptions = {},
): Promise<{ readonly text: string; readonly isError: boolean }> {
  const env = parseEnvConfig(options.env ?? process.env);
  const modelConfig = options.resolveModel
    ? options.resolveModel(input.model, env)
    : resolveModelConfig(env, input.model);
  const workdir = input.workdir ?? options.cwd ?? process.cwd();
  const sessionDir = options.sessionDirFor
    ? options.sessionDirFor(workdir)
    : join(sessionRootDir(), randomUUID());
  mkdirSync(sessionDir, { recursive: true });

  const execBash = options.createExecBash
    ? options.createExecBash(workdir, env)
    : createExecBash({
        workdir,
        ...(env.SUBZERO_MAX_BASH_OUTPUT_CHARS === undefined
          ? {}
          : { maxOutputChars: env.SUBZERO_MAX_BASH_OUTPUT_CHARS }),
      });

  const host: SubzeroHost = {
    route: {
      provider: modelConfig.provider,
      model: modelConfig.model,
      ...(modelConfig.reasoningEffort === undefined ? {} : { reasoningEffort: modelConfig.reasoningEffort }),
      ...(modelConfig.contextWindow === undefined ? {} : { contextWindow: modelConfig.contextWindow }),
    },
    callModel: createCallModel(modelConfig, options.fetchImpl),
    execBash,
  };

  let lastMeterLine: string | undefined;
  let lastMeterSnapshot: MeterSnapshot | undefined;
  const result = await runSubzero({
    host,
    config: {
      workdir,
      sessionDir,
      meter: true,
      ...(options.policy === undefined ? {} : { policy: options.policy }),
      ...(modelConfig.prices === undefined ? {} : { prices: modelConfig.prices }),
      ...(input.max_turns === undefined ? {} : { maxTurns: input.max_turns }),
      ...(input.max_cost_usd === undefined ? {} : { maxCostUsd: input.max_cost_usd }),
    },
    task: input.task,
    signal,
    onEvent: (event) => {
      if (event.type === "meter") {
        lastMeterLine = event.line;
        lastMeterSnapshot = event.snapshot;
      }
    },
  });

  return options.formatOutcome
    ? options.formatOutcome(result, lastMeterSnapshot)
    : defaultFormatOutcome(result, lastMeterLine, modelConfig.contextWindow);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createSubzeroMcpServer(options: SubzeroMcpOptions = {}): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    { capabilities: { tools: {} } },
  );

  server.server.fallbackRequestHandler = (request) => {
    if (request.method === "server/discover") {
      return Promise.resolve({});
    }
    return Promise.reject(new McpError(ErrorCode.MethodNotFound, `Method not found: ${request.method}`));
  };

  server.registerTool(
    "delegate",
    {
      title: "Delegate to Subzero",
      description:
        "Run a FreeHand-style minimal-loop coding subagent in an isolated session with a single bash tool, self-editable transcript, and per-turn meter. Returns the handoff summary and final [harness] meter line.",
      inputSchema: DelegateInputSchema,
    },
    async (args, extra) => {
      try {
        const outcome = await runDelegate(args, extra.signal, options);
        return {
          content: [{ type: "text", text: outcome.text }],
          ...(outcome.isError ? { isError: true } : {}),
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `subzero delegate failed: ${errorMessage(error)}` }],
          isError: true,
        };
      }
    },
  );

  return server;
}
