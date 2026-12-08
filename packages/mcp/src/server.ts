import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import {
  DEFAULT_TIMEOUT_S,
  createIsolatedWorkspace,
  createSemaphore,
  formatMeter,
  mapWithConcurrencyLimit,
  parseTimeoutSeconds,
  pruneStaleSessions,
  runSubzero,
} from "@subzero/core";
import type {
  IsolationMode,
  MeterSnapshot,
  Semaphore,
  SubzeroEvent,
  SubzeroHost,
  SubzeroPolicy,
  SubzeroResult,
  WorkspaceSummary,
} from "@subzero/core";
import { z } from "zod";
import { createExecBash } from "./bash.js";
import { DEFAULT_MAX_CONCURRENCY, EnvConfigSchema, parseEnvConfig, resolveModelConfig } from "./config.js";
import type { EnvConfig, ResolvedModelConfig } from "./config.js";
import type { FetchLike } from "./http.js";
import { createCallModel } from "./providers/index.js";

export const MCP_SERVER_NAME = "subzero";
export const MCP_SERVER_VERSION = "0.1.0";

export const DelegateTaskItemSchema = z.object({
  name: z.string().trim().min(1).optional().describe("Optional label for this child task"),
  task: z.string().trim().min(1).describe("Complete self-contained task brief"),
  workdir: z.string().min(1).optional().describe("Working directory override for this task"),
  model: z.string().min(1).optional().describe("Model override for this task"),
  isolation: z.enum(["shared", "worktree"]).optional().describe("Workspace isolation for this task"),
});

export type DelegateTaskItem = z.infer<typeof DelegateTaskItemSchema>;

export const DelegateInputSchema = z.object({
  task: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Self-contained task brief for single delegation (mutually exclusive with tasks)"),
  tasks: z
    .array(DelegateTaskItemSchema)
    .min(1)
    .max(8)
    .optional()
    .describe("Parallel batch of 1-8 subagent tasks (mutually exclusive with task)"),
  workdir: z
    .string()
    .min(1)
    .optional()
    .describe("Working directory for bash commands (defaults to the MCP server working directory)"),
  model: z.string().min(1).optional().describe("Model override (defaults to SUBZERO_MODEL)"),
  isolation: z
    .enum(["shared", "worktree"])
    .optional()
    .describe('Workspace isolation: "shared" (default) or "worktree" (detached git worktree)'),
  max_turns: z.number().int().min(1).max(10_000).optional().describe("Maximum model turns before stopping"),
  max_cost_usd: z.number().positive().max(100_000).optional().describe("Maximum spend in USD before stopping"),
  max_duration_s: z
    .number()
    .int()
    .min(1)
    .max(86_400)
    .optional()
    .describe("Maximum wall-clock duration in seconds before stopping"),
});

export type DelegateInput = z.infer<typeof DelegateInputSchema>;

export interface DelegateOutcome {
  readonly text: string;
  readonly isError: boolean;
}

interface ResolvedTask {
  readonly label: string;
  readonly task: string;
  readonly workdir?: string;
  readonly model?: string;
  readonly isolation: IsolationMode;
  readonly maxTurns?: number;
  readonly maxCostUsd?: number;
  readonly maxDurationS?: number;
}

export interface SubzeroMcpOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
  readonly fetchImpl?: FetchLike;
  readonly resolveModel?: (modelOverride: string | undefined, env: EnvConfig) => ResolvedModelConfig;
  readonly resolveWorkdir?: (requestedWorkdir: string | undefined) => string;
  readonly createExecBash?: (workdir: string, env: EnvConfig) => SubzeroHost["execBash"];
  readonly sessionDirFor?: (workdir: string) => string;
  readonly maxConcurrency?: number;
  readonly semaphore?: Semaphore;
  readonly policy?: SubzeroPolicy;
  readonly onProgress?: (event: SubzeroEvent) => void;
  readonly formatOutcome?: (
    result: SubzeroResult,
    lastMeter: MeterSnapshot | undefined,
  ) => DelegateOutcome;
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
): DelegateOutcome {
  if (result.status === "bypassed_policy") {
    const summary = `${result.summary}; use the host's native subagent tool for lower-tier models or set SUBZERO_POLICY=always.`;
    const bypassedResult: SubzeroResult = { ...result, summary };
    const text =
      lastMeterLine === undefined
        ? formatDelegateResult(bypassedResult, contextWindow)
        : [summary, "", lastMeterLine].join("\n");
    return { text, isError: true };
  }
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

function appendWorkspaceSummary(outcome: DelegateOutcome, workspace: WorkspaceSummary): DelegateOutcome {
  if (workspace.mode !== "worktree") {
    return outcome;
  }
  const lines = [
    `worktree_changed_files: ${workspace.changedFiles.length > 0 ? workspace.changedFiles.join(", ") : "none"}`,
    ...(workspace.patchPath === undefined ? [] : [`patch: ${workspace.patchPath}`]),
    ...(workspace.preservedWorktreePath === undefined ? [] : [`worktree: ${workspace.preservedWorktreePath}`]),
  ];
  return { ...outcome, text: `${outcome.text}\n\n${lines.join("\n")}` };
}

function resolvePolicy(explicit: SubzeroPolicy | undefined, rawEnv: NodeJS.ProcessEnv): SubzeroPolicy {
  if (explicit !== undefined) {
    return explicit;
  }
  switch (rawEnv.SUBZERO_POLICY?.trim().toLowerCase()) {
    case "always":
      return { mode: "always" };
    case "never":
      return { mode: "never" };
    default:
      return { mode: "auto" };
  }
}

function normalizeTasks(input: DelegateInput): readonly ResolvedTask[] {
  const trimmedTask = input.task?.trim();
  const hasTask = trimmedTask !== undefined && trimmedTask.length > 0;
  const hasTasks = input.tasks !== undefined && input.tasks.length > 0;
  if (hasTask === hasTasks) {
    throw new McpError(ErrorCode.InvalidParams, "Invalid arguments for tool delegate: provide either task or tasks");
  }
  if (hasTask && trimmedTask !== undefined) {
    return [
      {
        label: "delegate",
        task: trimmedTask,
        ...(input.workdir === undefined ? {} : { workdir: input.workdir }),
        ...(input.model === undefined ? {} : { model: input.model }),
        isolation: input.isolation ?? "shared",
        ...(input.max_turns === undefined ? {} : { maxTurns: input.max_turns }),
        ...(input.max_cost_usd === undefined ? {} : { maxCostUsd: input.max_cost_usd }),
        ...(input.max_duration_s === undefined ? {} : { maxDurationS: input.max_duration_s }),
      },
    ];
  }
  return (input.tasks ?? []).map((item, index) => {
    const workdir = item.workdir ?? input.workdir;
    const model = item.model ?? input.model;
    return {
      label: item.name ?? `task-${index + 1}`,
      task: item.task.trim(),
      ...(workdir === undefined ? {} : { workdir }),
      ...(model === undefined ? {} : { model }),
      isolation: item.isolation ?? input.isolation ?? "shared",
      ...(input.max_turns === undefined ? {} : { maxTurns: input.max_turns }),
      ...(input.max_cost_usd === undefined ? {} : { maxCostUsd: input.max_cost_usd }),
      ...(input.max_duration_s === undefined ? {} : { maxDurationS: input.max_duration_s }),
    };
  });
}

async function runSingleTask(
  item: ResolvedTask,
  signal: AbortSignal,
  options: SubzeroMcpOptions,
  env: EnvConfig,
  semaphore: Semaphore,
): Promise<DelegateOutcome> {
  let release: () => void;
  try {
    release = await semaphore.acquire(signal);
  } catch (error) {
    if (signal.aborted) {
      return { text: "subzero delegate aborted while waiting for a concurrency slot", isError: true };
    }
    throw error;
  }
  let workspace: ReturnType<typeof createIsolatedWorkspace> | undefined;
  try {
    const modelConfig = options.resolveModel
      ? options.resolveModel(item.model, env)
      : resolveModelConfig(env, item.model);
    const baseWorkdir = options.resolveWorkdir
      ? options.resolveWorkdir(item.workdir)
      : item.workdir ?? options.cwd ?? process.cwd();
    const sessionDir = options.sessionDirFor
      ? options.sessionDirFor(baseWorkdir)
      : join(sessionRootDir(), randomUUID());
    mkdirSync(sessionDir, { recursive: true });
    pruneStaleSessions(dirname(sessionDir), { excludeNames: new Set([basename(sessionDir)]) });

    workspace = createIsolatedWorkspace({ workdir: baseWorkdir, sessionDir, mode: item.isolation });
    const workdir = workspace.workdir;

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
        policy: resolvePolicy(options.policy, options.env ?? process.env),
        ...(modelConfig.prices === undefined ? {} : { prices: modelConfig.prices }),
        ...(item.maxTurns === undefined ? {} : { maxTurns: item.maxTurns }),
        ...(item.maxCostUsd === undefined ? {} : { maxCostUsd: item.maxCostUsd }),
        ...(item.maxDurationS === undefined
          ? {}
          : { maxDurationS: parseTimeoutSeconds(item.maxDurationS, DEFAULT_TIMEOUT_S) }),
      },
      task: item.task,
      signal,
      onEvent: (event) => {
        if (event.type === "meter") {
          lastMeterLine = event.line;
          lastMeterSnapshot = event.snapshot;
        }
        options.onProgress?.(event);
      },
    });

    const outcome = options.formatOutcome
      ? options.formatOutcome(result, lastMeterSnapshot)
      : defaultFormatOutcome(result, lastMeterLine, modelConfig.contextWindow);
    return appendWorkspaceSummary(outcome, workspace.finalize({ preserveIfDirty: true }));
  } catch (error) {
    if (workspace !== undefined) {
      workspace.finalize({ preserveIfDirty: true });
    }
    throw error;
  } finally {
    release();
  }
}

export async function runDelegate(
  input: DelegateInput,
  signal: AbortSignal,
  options: SubzeroMcpOptions = {},
): Promise<DelegateOutcome> {
  const items = normalizeTasks(input);
  const env = parseEnvConfig(options.env ?? process.env);
  const concurrency = options.maxConcurrency ?? env.SUBZERO_MAX_CONCURRENCY ?? DEFAULT_MAX_CONCURRENCY;
  const semaphore = options.semaphore ?? createSemaphore(concurrency);

  if (items.length === 1) {
    const first = items[0];
    if (first === undefined) {
      throw new McpError(ErrorCode.InvalidParams, "Invalid arguments for tool delegate: provide either task or tasks");
    }
    return runSingleTask(first, signal, options, env, semaphore);
  }

  const outcomes = await mapWithConcurrencyLimit(items, concurrency, async (item) => {
    try {
      const outcome = await runSingleTask(item, signal, options, env, semaphore);
      return { ...outcome, label: item.label };
    } catch (error) {
      return { label: item.label, text: `subzero delegate failed: ${errorMessage(error)}`, isError: true };
    }
  });
  return {
    text: outcomes.map((outcome) => `### ${outcome.label}\n${outcome.text}`).join("\n\n"),
    isError: outcomes.some((outcome) => outcome.isError),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createSubzeroMcpServer(options: SubzeroMcpOptions = {}): McpServer {
  const { SUBZERO_MAX_CONCURRENCY } = EnvConfigSchema.pick({ SUBZERO_MAX_CONCURRENCY: true }).parse(
    options.env ?? process.env,
  );
  const concurrency = options.maxConcurrency ?? SUBZERO_MAX_CONCURRENCY ?? DEFAULT_MAX_CONCURRENCY;
  const semaphore = options.semaphore ?? createSemaphore(concurrency);
  const scopedOptions: SubzeroMcpOptions = { ...options, maxConcurrency: concurrency, semaphore };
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
      const progressToken = extra._meta?.progressToken;
      let stepCount = 0;
      const onProgress =
        progressToken === undefined
          ? undefined
          : (event: SubzeroEvent): void => {
              let message: string | undefined;
              if (event.type === "turn_start") {
                message = `turn ${event.turn} started`;
              } else if (event.type === "tool_start") {
                message = event.description === undefined ? `bash: ${event.command}` : `bash: ${event.description}`;
              } else if (event.type === "meter") {
                message = event.line;
              }
              if (message === undefined) {
                return;
              }
              stepCount += 1;
              void extra
                .sendNotification({
                  method: "notifications/progress",
                  params: { progressToken, progress: stepCount, message },
                })
                .catch(() => undefined);
            };
      try {
        const outcome = await runDelegate(
          args,
          extra.signal,
          onProgress === undefined ? scopedOptions : { ...scopedOptions, onProgress },
        );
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
