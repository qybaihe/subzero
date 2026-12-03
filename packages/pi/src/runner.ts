import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  emptyUsage,
  formatMeter,
  runSubzero,
  type MeterSnapshot,
  type SubzeroEvent,
  type SubzeroHost,
  type SubzeroPolicy,
  type SubzeroResult,
  type SubzeroStopReason,
  type TokenUsage,
} from "@subzero/core";
import type { Api, Model } from "@earendil-works/pi-ai";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { z } from "zod";
import { createPiBashExecutor } from "./bash.js";
import { createPiModelCaller, resolveChildModel, toModelRoute, type PiModelRegistry } from "./model.js";
import { MAX_CONCURRENCY, type DelegatedTask, type SubagentRequest, type ThinkingLevel } from "./schema.js";

export const ChildUsageSchema = z.object({
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  cacheWriteTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number().optional(),
  turns: z.number(),
  toolCalls: z.number(),
  contextEdits: z.number(),
  elapsedMs: z.number(),
});

export type ChildUsage = z.infer<typeof ChildUsageSchema>;

export interface ChildRunRecord {
  readonly childId: string;
  readonly name: string;
  readonly description: string;
  readonly cwd: string;
  readonly model: string;
  readonly status: SubzeroStopReason;
  readonly summary: string;
  readonly usage: ChildUsage;
  readonly meterLine?: string;
  readonly transcriptPath: string;
}

export const ChildProgressStateSchema = z.enum([
  "pending",
  "running",
  "completed",
  "aborted",
  "max_turns",
  "max_cost",
  "refusal",
  "error",
  "bypassed_policy",
]);
export type ChildProgressState = z.infer<typeof ChildProgressStateSchema>;

export const ChildProgressSchema = z.object({
  childId: z.string(),
  name: z.string(),
  description: z.string(),
  model: z.string(),
  state: ChildProgressStateSchema,
  activity: z.string(),
  meterLine: z.string().optional(),
});
export type ChildProgress = z.infer<typeof ChildProgressSchema>;

export const SubagentToolDetailsSchema = z.object({
  mode: z.enum(["single", "parallel"]),
  isError: z.boolean(),
  children: z.array(ChildProgressSchema),
  usage: ChildUsageSchema,
});
export type SubagentToolDetails = z.infer<typeof SubagentToolDetailsSchema>;

export interface SubagentRunOutput {
  readonly text: string;
  readonly details: SubagentToolDetails;
}

export interface RunChildOptions {
  readonly task: DelegatedTask;
  readonly registry: PiModelRegistry;
  readonly parentModel?: Model<Api>;
  readonly defaultThinking?: ThinkingLevel;
  readonly sessionsRoot: string;
  readonly policy?: SubzeroPolicy;
  readonly maxTurns?: number;
  readonly maxCostUsd?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: ChildProgress) => void;
}

export function defaultSessionsRoot(): string {
  return join(getAgentDir(), "subzero", "sessions");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function aggregateUsage(records: readonly ChildRunRecord[], elapsedMs: number): ChildUsage {
  let usage = emptyUsage();
  let turns = 0;
  let toolCalls = 0;
  let contextEdits = 0;
  for (const record of records) {
    const next = record.usage;
    const costUsd =
      usage.costUsd !== undefined || next.costUsd !== undefined
        ? (usage.costUsd ?? 0) + (next.costUsd ?? 0)
        : undefined;
    usage = {
      inputTokens: usage.inputTokens + next.inputTokens,
      cachedInputTokens: usage.cachedInputTokens + next.cachedInputTokens,
      cacheWriteTokens: usage.cacheWriteTokens + next.cacheWriteTokens,
      outputTokens: usage.outputTokens + next.outputTokens,
      ...(costUsd === undefined ? {} : { costUsd }),
    };
    turns += next.turns;
    toolCalls += next.toolCalls;
    contextEdits += next.contextEdits;
  }
  return { ...usage, turns, toolCalls, contextEdits, elapsedMs };
}

export function fallbackMeterLine(model: string, usage: ChildUsage): string {
  const snapshot: MeterSnapshot = {
    turn: usage.turns,
    contextTokens: 0,
    inputTokens: usage.inputTokens,
    cachedInputTokens: usage.cachedInputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.costUsd === undefined ? {} : { costUsd: usage.costUsd }),
    elapsedMs: usage.elapsedMs,
    contextEdits: usage.contextEdits,
    tokensSinceLastEdit: 0,
  };
  return `${formatMeter(snapshot)} | model ${model}`;
}

export function formatChildHandoff(record: ChildRunRecord): string {
  const meter = record.meterLine ?? fallbackMeterLine(record.model, record.usage);
  if (record.status === "completed") {
    const body = record.summary.trim().length > 0 ? record.summary.trim() : "(no output)";
    return `${body}\n\n${meter}`;
  }
  const reason = record.summary.trim().length > 0 ? record.summary.trim() : "(no output)";
  return `Status: ${record.status}\n${reason}\nTranscript: ${record.transcriptPath}\n\n${meter}`;
}

export function formatSubagentOutput(mode: "single" | "parallel", records: readonly ChildRunRecord[]): string {
  const first = records[0];
  if (mode === "single" && first !== undefined) {
    return formatChildHandoff(first);
  }
  const succeeded = records.filter((record) => record.status === "completed").length;
  const sections = records.map((record) => {
    const header = `### [${record.name}] ${record.status} (${record.model})`;
    return `${header}\n\n${formatChildHandoff(record)}`;
  });
  return `Parallel: ${succeeded}/${records.length} succeeded\n\n${sections.join("\n\n---\n\n")}`;
}

export function isFailedStatus(status: ChildProgressState): boolean {
  return status !== "pending" && status !== "running" && status !== "completed";
}

export async function mapWithConcurrencyLimit<TIn, TOut>(
  items: readonly TIn[],
  concurrency: number,
  fn: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
  if (items.length === 0) {
    return [];
  }
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results: TOut[] = new Array<TOut>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      const item = items[current];
      if (item !== undefined) {
        results[current] = await fn(item, current);
      }
    }
  });
  await Promise.all(workers);
  return results;
}

function describeEvent(event: SubzeroEvent): string | undefined {
  switch (event.type) {
    case "turn_start":
      return `turn ${event.turn}`;
    case "assistant_text":
      return undefined;
    case "tool_start":
      return `$ ${event.description ?? event.command}`;
    case "tool_end":
      return event.result.type === "exited" ? `exit ${event.result.exitCode}` : event.result.type;
    case "context_edit":
      return `context edited (${event.beforeItems} -> ${event.afterItems} items)`;
    case "context_revert":
      return "context edit reverted";
    case "meter":
    case "finished":
      return undefined;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
}

function abortedResult(transcriptPath: string): SubzeroResult {
  return {
    status: "aborted",
    summary: "aborted by caller",
    usage: { ...emptyUsage(), turns: 0, toolCalls: 0, contextEdits: 0, elapsedMs: 0 },
    transcriptPath,
  };
}

function errorResult(error: unknown, transcriptPath: string): SubzeroResult {
  return {
    status: "error",
    summary: errorMessage(error),
    usage: { ...emptyUsage(), turns: 0, toolCalls: 0, contextEdits: 0, elapsedMs: 0 },
    transcriptPath,
  };
}

function initialModelLabel(registry: PiModelRegistry, parentModel: Model<Api> | undefined, spec?: string): string {
  if (spec !== undefined) {
    return spec;
  }
  if (parentModel !== undefined) {
    return `${parentModel.provider}/${parentModel.id}`;
  }
  const available = registry.getAvailable()[0];
  return available === undefined ? "unresolved" : `${available.provider}/${available.id}`;
}

export async function runChild(options: RunChildOptions): Promise<ChildRunRecord> {
  const childId = randomUUID();
  const sessionDir = join(options.sessionsRoot, childId);
  const transcriptPath = join(sessionDir, "transcript.json");
  const name = options.task.name ?? options.task.description;

  let modelLabel = initialModelLabel(options.registry, options.parentModel, options.task.model);
  let meterLine: string | undefined;
  const emit = (state: ChildProgressState, activity: string): void => {
    options.onProgress?.({
      childId,
      name,
      description: options.task.description,
      model: modelLabel,
      state,
      activity,
      ...(meterLine === undefined ? {} : { meterLine }),
    });
  };

  if (options.signal?.aborted) {
    const result = abortedResult(transcriptPath);
    return {
      childId,
      name,
      description: options.task.description,
      cwd: options.task.cwd,
      model: modelLabel,
      status: result.status,
      summary: result.summary,
      usage: result.usage,
      transcriptPath,
    };
  }

  emit("running", "starting");

  let result: SubzeroResult;
  try {
    const { model, thinking: specThinking } = resolveChildModel(options.registry, options.parentModel, options.task.model);
    const thinking = options.task.thinking ?? specThinking ?? options.defaultThinking;
    modelLabel = `${model.provider}/${model.id}`;
    const host: SubzeroHost = {
      route: toModelRoute(model, thinking),
      callModel: createPiModelCaller({
        registry: options.registry,
        model,
        ...(thinking === undefined ? {} : { thinking }),
        sessionId: childId,
      }),
      execBash: createPiBashExecutor({ cwd: options.task.cwd }),
    };
    emit("running", "turn 1");
    result = await runSubzero({
      host,
      config: {
        workdir: options.task.cwd,
        sessionDir,
        policy: options.policy ?? { mode: "always" },
        ...(options.maxTurns === undefined ? {} : { maxTurns: options.maxTurns }),
        ...(options.maxCostUsd === undefined ? {} : { maxCostUsd: options.maxCostUsd }),
      },
      task: options.task.prompt,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      onEvent: (event) => {
        if (event.type === "meter") {
          meterLine = event.line;
        }
        const activity = describeEvent(event);
        if (activity !== undefined) {
          emit("running", activity);
        }
      },
    });
  } catch (error) {
    result = errorResult(error, transcriptPath);
  }

  const record: ChildRunRecord = {
    childId,
    name,
    description: options.task.description,
    cwd: options.task.cwd,
    model: modelLabel,
    status: result.status,
    summary: result.summary,
    usage: result.usage,
    ...(meterLine === undefined ? {} : { meterLine }),
    transcriptPath: result.transcriptPath,
  };
  emit(record.status, record.status);
  return record;
}

export interface ExecuteSubagentOptions {
  readonly request: SubagentRequest;
  readonly registry: PiModelRegistry;
  readonly parentModel?: Model<Api>;
  readonly defaultThinking?: ThinkingLevel;
  readonly sessionsRoot?: string;
  readonly maxConcurrency?: number;
  readonly policy?: SubzeroPolicy;
  readonly maxTurns?: number;
  readonly maxCostUsd?: number;
  readonly signal?: AbortSignal;
  readonly onUpdate?: (output: SubagentRunOutput) => void;
}

export async function executeSubagent(options: ExecuteSubagentOptions): Promise<SubagentRunOutput> {
  const { request } = options;
  const sessionsRoot = options.sessionsRoot ?? defaultSessionsRoot();
  const startedAt = performance.now();
  const tasks = request.mode === "single" ? [request.task] : request.tasks;
  const progress: ChildProgress[] = tasks.map((task) => ({
    childId: "",
    name: task.name ?? task.description,
    description: task.description,
    model: task.model ?? (options.parentModel ? `${options.parentModel.provider}/${options.parentModel.id}` : "default"),
    state: "pending",
    activity: "queued",
  }));
  const records: ChildRunRecord[] = new Array<ChildRunRecord>(tasks.length);

  const emitUpdate = (): void => {
    if (options.onUpdate === undefined) {
      return;
    }
    const completed = records.filter((record) => record !== undefined);
    const running = progress.filter((child) => child.state === "running").length;
    const text =
      request.mode === "single"
        ? (completed[0] !== undefined ? formatChildHandoff(completed[0]) : `${progress[0]?.activity ?? "running"}...`)
        : `Parallel: ${completed.length}/${tasks.length} done, ${running} running\n\n${progress
            .map((child) => `- [${child.name}] ${child.state}: ${child.meterLine ?? child.activity}`)
            .join("\n")}`;
    options.onUpdate({
      text,
      details: {
        mode: request.mode,
        isError: completed.some((record) => record.status !== "completed"),
        children: [...progress],
        usage: aggregateUsage(completed, performance.now() - startedAt),
      },
    });
  };

  const runOne = async (task: DelegatedTask, index: number): Promise<ChildRunRecord> => {
    const record = await runChild({
      task,
      registry: options.registry,
      parentModel: options.parentModel,
      defaultThinking: options.defaultThinking,
      sessionsRoot,
      policy: options.policy,
      maxTurns: options.maxTurns,
      maxCostUsd: options.maxCostUsd,
      signal: options.signal,
      onProgress: (update) => {
        progress[index] = update;
        emitUpdate();
      },
    });
    records[index] = record;
    progress[index] = {
      childId: record.childId,
      name: record.name,
      description: record.description,
      model: record.model,
      state: record.status,
      activity: record.status,
      ...(record.meterLine === undefined ? {} : { meterLine: record.meterLine }),
    };
    emitUpdate();
    return record;
  };

  if (request.mode === "single") {
    await runOne(request.task, 0);
  } else {
    await mapWithConcurrencyLimit(tasks, options.maxConcurrency ?? MAX_CONCURRENCY, runOne);
  }

  const finalRecords = records.filter((record) => record !== undefined);
  const isError =
    request.mode === "single"
      ? finalRecords[0]?.status !== "completed"
      : finalRecords.some((record) => isFailedStatus(record.status));

  return {
    text: formatSubagentOutput(request.mode, finalRecords),
    details: {
      mode: request.mode,
      isError,
      children: [...progress],
      usage: aggregateUsage(finalRecords, performance.now() - startedAt),
    },
  };
}
