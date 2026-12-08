import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  addUsage,
  createIsolatedWorkspace,
  emptyUsage,
  formatMeter,
  mapWithConcurrencyLimit,
  pruneStaleSessions,
  runSubzero,
  type IsolatedWorkspace,
  type MeterSnapshot,
  type ModelPrices,
  type SubzeroEvent,
  type SubzeroHost,
  type SubzeroPolicy,
  type SubzeroResult,
  type SubzeroStopReason,
  type TimeoutSeconds,
  type TokenUsage,
  type WorkspaceSummary,
} from "@subzero/core";
import type { Api, Model } from "@earendil-works/pi-ai";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { z } from "zod";
import { createPiBashExecutor } from "./bash.js";
import { createPiModelCaller, resolveChildModel, toModelRoute, type PiModelRegistry } from "./model.js";
import { MAX_CONCURRENCY, type DelegatedTask, type SubagentRequest, type ThinkingLevel } from "./schema.js";

export { mapWithConcurrencyLimit } from "@subzero/core";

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
  readonly prices?: ModelPrices;
  readonly transcriptPath: string;
  readonly patchPath?: string;
  readonly preservedWorktreePath?: string;
  readonly changedFiles?: readonly string[];
}

export const ChildProgressStateSchema = z.enum([
  "pending",
  "running",
  "completed",
  "aborted",
  "max_turns",
  "max_cost",
  "max_duration",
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
  handoff: z.string().optional(),
  prompt: z.string().optional(),
  usage: ChildUsageSchema.optional(),
  patchPath: z.string().optional(),
  preservedWorktreePath: z.string().optional(),
  changedFiles: z.array(z.string()).readonly().optional(),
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
  readonly prices?: ModelPrices;
}

const MeterSummarySchema = z.object({
  turn: z.number().int().nonnegative(),
  contextTokens: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative().optional(),
  elapsedMinutes: z.number().nonnegative().optional(),
});

export type MeterSummary = z.infer<typeof MeterSummarySchema>;

const METER_PATTERN =
  /^\[harness\] turn (\d+) \| context ([\d,]+)(?: \/ [\d,]+)? tokens \| total in ([\d,]+) \(cached ([\d,]+)\) out ([\d,]+)(?: \| \$([0-9]+(?:\.[0-9]+)?))?(?: \| ([0-9]+(?:\.[0-9]+)?) min elapsed)?/;

function parseGroupedInt(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

export function parseMeterSummary(line: string): MeterSummary | undefined {
  const match = METER_PATTERN.exec(line.trim());
  if (match === null) {
    return undefined;
  }
  const [, turn, contextTokens, inputTokens, cachedInputTokens, outputTokens, costUsd, elapsedMinutes] = match;
  if (
    turn === undefined ||
    contextTokens === undefined ||
    inputTokens === undefined ||
    cachedInputTokens === undefined ||
    outputTokens === undefined
  ) {
    return undefined;
  }
  const parsed = MeterSummarySchema.safeParse({
    turn: parseGroupedInt(turn),
    contextTokens: parseGroupedInt(contextTokens),
    inputTokens: parseGroupedInt(inputTokens),
    cachedInputTokens: parseGroupedInt(cachedInputTokens),
    outputTokens: parseGroupedInt(outputTokens),
    ...(costUsd === undefined ? {} : { costUsd: Number(costUsd) }),
    ...(elapsedMinutes === undefined ? {} : { elapsedMinutes: Number(elapsedMinutes) }),
  });
  return parsed.success ? parsed.data : undefined;
}

function zeroChildUsage(): ChildUsage {
  return { ...emptyUsage(), turns: 0, toolCalls: 0, contextEdits: 0, elapsedMs: 0 };
}

function addChildUsage(total: ChildUsage, delta: ChildUsage): ChildUsage {
  return {
    ...addUsage(total, delta),
    turns: total.turns + delta.turns,
    toolCalls: total.toolCalls + delta.toolCalls,
    contextEdits: total.contextEdits + delta.contextEdits,
    elapsedMs: total.elapsedMs + delta.elapsedMs,
  };
}

function childUsageFromMeter(meter: MeterSummary): ChildUsage {
  return {
    inputTokens: meter.inputTokens,
    cachedInputTokens: meter.cachedInputTokens,
    cacheWriteTokens: 0,
    outputTokens: meter.outputTokens,
    ...(meter.costUsd === undefined ? {} : { costUsd: meter.costUsd }),
    turns: meter.turn,
    toolCalls: 0,
    contextEdits: 0,
    elapsedMs: 0,
  };
}

function latestChildUsage(child: ChildProgress): ChildUsage | undefined {
  if (child.usage !== undefined) {
    return child.usage;
  }
  if (child.meterLine === undefined) {
    return undefined;
  }
  const meter = parseMeterSummary(child.meterLine);
  return meter === undefined ? undefined : childUsageFromMeter(meter);
}

function unmeteredFinishedUsage(finished: ChildUsage, known: ChildUsage): ChildUsage {
  const costUsd = finished.costUsd === undefined ? undefined : Math.max(0, finished.costUsd - (known.costUsd ?? 0));
  return {
    inputTokens: Math.max(0, finished.inputTokens - known.inputTokens),
    cachedInputTokens: Math.max(0, finished.cachedInputTokens - known.cachedInputTokens),
    cacheWriteTokens: Math.max(0, finished.cacheWriteTokens - known.cacheWriteTokens),
    outputTokens: Math.max(0, finished.outputTokens - known.outputTokens),
    ...(costUsd === undefined ? {} : { costUsd }),
    turns: Math.max(0, finished.turns - known.turns),
    toolCalls: Math.max(0, finished.toolCalls - known.toolCalls),
    contextEdits: Math.max(0, finished.contextEdits - known.contextEdits),
    elapsedMs: 0,
  };
}

export function aggregateLiveUsage(
  children: readonly ChildProgress[],
  finishedUsage: ChildUsage,
  elapsedMs: number,
): ChildUsage {
  if (children.length === 0) {
    return { ...finishedUsage, elapsedMs };
  }
  let total = zeroChildUsage();
  let finishedKnown = zeroChildUsage();
  let hasUnmeteredFinished = false;
  for (const child of children) {
    const latest = latestChildUsage(child);
    if (latest !== undefined) {
      total = addChildUsage(total, latest);
      if (child.state !== "pending" && child.state !== "running") {
        finishedKnown = addChildUsage(finishedKnown, latest);
      }
    } else if (child.state !== "pending" && child.state !== "running") {
      hasUnmeteredFinished = true;
    }
  }
  if (hasUnmeteredFinished) {
    total = addChildUsage(total, unmeteredFinishedUsage(finishedUsage, finishedKnown));
  }
  return { ...total, elapsedMs };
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
  readonly maxDurationS?: TimeoutSeconds;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: ChildProgress) => void;
}

export function defaultSessionsRoot(): string {
  return join(getAgentDir(), "subzero", "sessions");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolvePolicy(explicit: SubzeroPolicy | undefined): SubzeroPolicy {
  if (explicit !== undefined) {
    return explicit;
  }
  switch (process.env.SUBZERO_POLICY?.trim().toLowerCase()) {
    case "always":
      return { mode: "always" };
    case "never":
      return { mode: "never" };
    default:
      return { mode: "auto" };
  }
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

export function formatChildHandoffBody(record: ChildRunRecord): string {
  const reason = record.summary.trim().length > 0 ? record.summary.trim() : "(no output)";
  const lines: string[] = [];
  if (record.status === "completed") {
    lines.push(reason);
  } else {
    lines.push(`Status: ${record.status}`, reason);
    if (record.status === "bypassed_policy") {
      lines.push('Model bypassed by Subzero auto policy; pass a frontier model or configure policy: { mode: "always" }');
    }
    lines.push(`Transcript: ${record.transcriptPath}`);
  }
  if (record.patchPath !== undefined || record.preservedWorktreePath !== undefined) {
    if (record.preservedWorktreePath !== undefined) {
      lines.push(`Worktree: ${record.preservedWorktreePath}`);
    }
    if (record.patchPath !== undefined) {
      lines.push(`Patch: ${record.patchPath}`);
    }
    if (record.changedFiles !== undefined) {
      lines.push(`Changed files: ${record.changedFiles.join(", ")}`);
    }
  }
  return lines.join("\n");
}

export function formatChildHandoff(record: ChildRunRecord): string {
  const meter = record.meterLine ?? fallbackMeterLine(record.model, record.usage);
  return `${formatChildHandoffBody(record)}\n\n${meter}`;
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
  let prices: ModelPrices | undefined;
  const emit = (state: ChildProgressState, activity: string, record?: ChildRunRecord): void => {
    options.onProgress?.({
      childId,
      name,
      description: options.task.description,
      prompt: options.task.prompt,
      model: modelLabel,
      state,
      activity,
      ...(meterLine === undefined ? {} : { meterLine }),
      ...(record === undefined ? {} : { handoff: formatChildHandoffBody(record), usage: record.usage }),
      ...(record?.patchPath === undefined ? {} : { patchPath: record.patchPath }),
      ...(record?.preservedWorktreePath === undefined ? {} : { preservedWorktreePath: record.preservedWorktreePath }),
      ...(record?.changedFiles === undefined ? {} : { changedFiles: record.changedFiles }),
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
  let workspace: IsolatedWorkspace | undefined;
  let workspaceSummary: WorkspaceSummary | undefined;
  try {
    workspace = createIsolatedWorkspace({
      workdir: options.task.cwd,
      sessionDir,
      mode: options.task.isolation,
    });
    const workdir = workspace.workdir;
    const maxDurationS = options.task.maxDurationS ?? options.maxDurationS;
    const { model, thinking: specThinking } = resolveChildModel(options.registry, options.parentModel, options.task.model);
    const thinking = options.task.thinking ?? specThinking ?? options.defaultThinking;
    modelLabel = `${model.provider}/${model.id}`;
    prices = {
      input: model.cost.input,
      cachedInput: model.cost.cacheRead,
      cacheWrite: model.cost.cacheWrite,
      output: model.cost.output,
    };
    const host: SubzeroHost = {
      route: toModelRoute(model, thinking),
      callModel: createPiModelCaller({
        registry: options.registry,
        model,
        ...(thinking === undefined ? {} : { thinking }),
        sessionId: childId,
      }),
      execBash: createPiBashExecutor({ cwd: workdir }),
    };
    emit("running", "turn 1");
    result = await runSubzero({
      host,
      config: {
        workdir,
        sessionDir,
        policy: resolvePolicy(options.policy),
        ...(options.maxTurns === undefined ? {} : { maxTurns: options.maxTurns }),
        ...(options.maxCostUsd === undefined ? {} : { maxCostUsd: options.maxCostUsd }),
        ...(maxDurationS === undefined ? {} : { maxDurationS }),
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
  } finally {
    if (workspace?.mode === "worktree") {
      try {
        workspaceSummary = workspace.finalize({ preserveIfDirty: true });
      } catch (error) {
        result = errorResult(error, transcriptPath);
      }
    }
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
    ...(prices === undefined ? {} : { prices }),
    transcriptPath: result.transcriptPath,
    ...(workspaceSummary?.patchPath === undefined ? {} : { patchPath: workspaceSummary.patchPath }),
    ...(workspaceSummary?.preservedWorktreePath === undefined
      ? {}
      : { preservedWorktreePath: workspaceSummary.preservedWorktreePath }),
    ...(workspaceSummary === undefined ? {} : { changedFiles: workspaceSummary.changedFiles }),
  };
  emit(record.status, record.status, record);
  return record;
}

function uniformPrices(records: readonly ChildRunRecord[]): ModelPrices | undefined {
  const first = records[0]?.prices;
  if (first === undefined) {
    return undefined;
  }
  const allMatch = records.every(
    (record) =>
      record.prices !== undefined &&
      record.prices.input === first.input &&
      record.prices.cachedInput === first.cachedInput &&
      record.prices.cacheWrite === first.cacheWrite &&
      record.prices.output === first.output,
  );
  return allMatch ? first : undefined;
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
  readonly maxDurationS?: TimeoutSeconds;
  readonly signal?: AbortSignal;
  readonly onUpdate?: (output: SubagentRunOutput) => void;
}

export async function executeSubagent(options: ExecuteSubagentOptions): Promise<SubagentRunOutput> {
  const { request } = options;
  const sessionsRoot = options.sessionsRoot ?? defaultSessionsRoot();
  pruneStaleSessions(sessionsRoot);
  const startedAt = performance.now();
  const tasks = request.mode === "single" ? [request.task] : request.tasks;
  const progress: ChildProgress[] = tasks.map((task) => ({
    childId: "",
    name: task.name ?? task.description,
    description: task.description,
    prompt: task.prompt,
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
    const finishedUsage = aggregateUsage(completed, performance.now() - startedAt);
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
        usage: aggregateLiveUsage(progress, finishedUsage, finishedUsage.elapsedMs),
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
      maxDurationS: options.maxDurationS,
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
      prompt: task.prompt,
      model: record.model,
      state: record.status,
      activity: record.status,
      ...(record.meterLine === undefined ? {} : { meterLine: record.meterLine }),
      handoff: formatChildHandoffBody(record),
      usage: record.usage,
      ...(record.patchPath === undefined ? {} : { patchPath: record.patchPath }),
      ...(record.preservedWorktreePath === undefined ? {} : { preservedWorktreePath: record.preservedWorktreePath }),
      ...(record.changedFiles === undefined ? {} : { changedFiles: record.changedFiles }),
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
  const prices = uniformPrices(finalRecords);

  return {
    text: formatSubagentOutput(request.mode, finalRecords),
    details: {
      mode: request.mode,
      isError,
      children: [...progress],
      usage: aggregateUsage(finalRecords, performance.now() - startedAt),
    },
    ...(prices === undefined ? {} : { prices }),
  };
}
