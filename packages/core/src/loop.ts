import { randomUUID } from "node:crypto";
import { ModelCallError } from "./errors.js";
import {
  addUsage,
  emptyUsage,
  estimateTokensAfterEdit,
  estimateTranscriptTokens,
  formatMeter,
  resolveUsageCost,
} from "./meter.js";
import { BASH_TOOL_SCHEMA, renderSystemPrompt } from "./prompt.js";
import { decidePolicy } from "./policy.js";
import { parseBashToolParameters } from "./schema.js";
import type { TranscriptItem } from "./schema.js";
import { FileTranscriptStore, repairToolPairs } from "./transcript.js";
import type { TranscriptEditCheck } from "./transcript.js";
import { isCallId, isTimeoutSeconds, parseCallId, parseTimeoutSeconds } from "./types.js";
import type {
  BashResult,
  BashToolParameters,
  ContextEditTiming,
  MeterSnapshot,
  ModelResponse,
  SubzeroEvent,
  SubzeroResult,
  SubzeroRunOptions,
  SubzeroStopReason,
  TimeoutSeconds,
} from "./types.js";

export const DEFAULT_TIMEOUT_S: TimeoutSeconds = (() => {
  const candidate = 120;
  if (!isTimeoutSeconds(candidate)) {
    throw new RangeError("default timeout must be between 1 and 86400 seconds");
  }
  return candidate;
})();

export const DEFAULT_MAX_TOOL_OUTPUT_CHARS = 40_000;
export const DEFAULT_MAX_TURNS = 1_000;
export const MAX_EMPTY_REPLIES = 3;

type ToolCallItem = Extract<TranscriptItem, { type: "tool_call" }>;

function isToolCall(item: TranscriptItem): item is ToolCallItem {
  return item.type === "tool_call";
}

export function truncateMiddle(text: string, limit: number, fullOutputPath?: string): string {
  if (limit <= 0 || text.length <= limit) {
    return text;
  }
  const head = Math.floor(limit / 2);
  const tail = limit - head;
  const removed = text.length - head - tail;
  const where = fullOutputPath === undefined ? "" : `; full output: ${fullOutputPath}`;
  return `${text.slice(0, head)}\n…[${removed} chars truncated${where}]…\n${text.slice(text.length - tail)}`;
}

export function extractAssistantText(items: readonly TranscriptItem[]): string {
  const chunks: string[] = [];
  for (const item of items) {
    if (item.type !== "message" || item.role !== "assistant") {
      continue;
    }
    if (typeof item.content === "string") {
      chunks.push(item.content);
    } else {
      for (const part of item.content) {
        if (part.type === "text") {
          chunks.push(part.text);
        }
      }
    }
  }
  return chunks.join("\n");
}

function bashStatusTail(result: BashResult, durationMs: number): string {
  switch (result.type) {
    case "exited":
      return `[exit ${result.exitCode}, ${(durationMs / 1000).toFixed(1)}s]`;
    case "timed_out":
      return `[killed after ${result.timeoutS}s timeout]`;
    case "aborted":
      return "[aborted]";
    default: {
      const _exhaustive: never = result;
      return _exhaustive;
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isPlainJsonObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface NormalizedTurnItems {
  readonly items: TranscriptItem[];
  readonly malformedArguments: ReadonlyMap<string, string>;
}

export function normalizeResponseItems(
  responseItems: readonly TranscriptItem[],
  usedCallIds: Set<string>,
): NormalizedTurnItems {
  const userMessages = responseItems.filter((item) => item.type === "message" && item.role === "user");
  const assistantMessages = responseItems.filter(
    (item) => item.type === "message" && item.role === "assistant",
  );
  const malformed = new Map<string, string>();
  const normalizedCalls: ToolCallItem[] = [];

  for (const call of responseItems.filter(isToolCall)) {
    let callId = call.callId.trim();
    if (!isCallId(callId) || usedCallIds.has(callId)) {
      callId = `call_${randomUUID()}`;
    }
    usedCallIds.add(callId);

    let args = call.arguments;
    try {
      const decoded: unknown = JSON.parse(args);
      if (!isPlainJsonObject(decoded)) {
        throw new Error("arguments must be a JSON object");
      }
    } catch (error) {
      malformed.set(callId, errorMessage(error));
      args = "{}";
    }
    normalizedCalls.push({ type: "tool_call", callId, name: call.name, arguments: args });
  }

  return {
    items: [...userMessages, ...assistantMessages, ...normalizedCalls],
    malformedArguments: malformed,
  };
}

export async function runSubzero(options: SubzeroRunOptions): Promise<SubzeroResult> {
  const { host, config, task, onEvent } = options;
  const signal = options.signal ?? new AbortController().signal;
  const now = (): number => host.now?.() ?? performance.now();
  const emit = (event: SubzeroEvent): void => {
    onEvent?.(event);
  };
  const startedAt = now();
  const store = new FileTranscriptStore(config.sessionDir);

  const policy = decidePolicy(host.route, config.policy);
  if (!policy.use) {
    const summary = `subzero bypassed for ${host.route.model} (${policy.reason})`;
    emit({ type: "finished", status: "bypassed_policy", summary });
    return {
      status: "bypassed_policy",
      summary,
      usage: { ...emptyUsage(), turns: 0, toolCalls: 0, contextEdits: 0, elapsedMs: now() - startedAt },
      transcriptPath: store.transcriptPath,
    };
  }

  const systemPrompt = renderSystemPrompt(store.transcriptPath);
  const defaultTimeoutS = config.defaultTimeoutS ?? DEFAULT_TIMEOUT_S;
  const maxToolOutputChars = config.maxToolOutputChars ?? DEFAULT_MAX_TOOL_OUTPUT_CHARS;
  const maxTurns = config.maxTurns ?? DEFAULT_MAX_TURNS;
  const meterEnabled = config.meter !== false;
  const estimate = (items: readonly TranscriptItem[]): number =>
    host.estimateTokens?.(items) ?? estimateTranscriptTokens(items);

  let items: TranscriptItem[] = [{ type: "message", role: "user", content: task }];
  let usage = emptyUsage();
  let totalCostUsd = 0;
  let costKnown = false;
  let turns = 0;
  let toolCalls = 0;
  let contextEdits = 0;
  let contextTokens = estimate(items);
  let tokensAtLastEdit = 0;
  let emptyReplies = 0;
  const notes: string[] = [];
  const usedCallIds = new Set<string>();

  store.save(items);
  store.markAccepted(items);

  const flushNotes = (): void => {
    if (notes.length === 0) {
      return;
    }
    items.push({ type: "message", role: "user", content: notes.join("\n") });
    notes.length = 0;
  };

  const applyEditCheck = (
    previousItems: readonly TranscriptItem[],
    check: TranscriptEditCheck,
    when: ContextEditTiming,
  ): TranscriptItem[] => {
    if (check.kind === "unchanged") {
      return [...previousItems];
    }
    if (check.kind === "rejected") {
      notes.push(
        `[harness] transcript.json edit was rejected (${check.reason}); the previous transcript is used.`,
      );
      return [...previousItems];
    }
    const beforeTokens = contextTokens;
    const afterTokens = estimateTokensAfterEdit(beforeTokens, previousItems, check.items, host.estimateTokens);
    contextEdits += 1;
    contextTokens = afterTokens;
    tokensAtLastEdit = afterTokens;
    for (const item of check.items) {
      if (item.type === "tool_call") {
        usedCallIds.add(item.callId);
      }
    }
    emit({
      type: "context_edit",
      when,
      beforeItems: check.beforeItems,
      afterItems: check.afterItems,
      beforeTokens,
      afterTokens,
    });
    const kept =
      check.tailItems > 0 ? `; the ${check.tailItems} items of the current turn were appended after them` : "";
    notes.push(
      `[harness] loaded your edited transcript.json (${check.beforeItems} -> ${check.editedItems} items${kept}).`,
    );
    return check.items;
  };

  const executeBashCall = async (
    call: ToolCallItem,
    callIndex: number,
    malformedReason: string | undefined,
  ): Promise<{ output: string; aborted: boolean }> => {
    const callId = parseCallId(call.callId);
    if (malformedReason !== undefined) {
      return {
        output: `bash: invalid arguments (truncated or invalid JSON: ${malformedReason}); the command was not run. Emit a complete bash tool call.`,
        aborted: false,
      };
    }
    if (call.name !== "bash") {
      return { output: `unknown tool "${call.name}"; only bash is available`, aborted: false };
    }
    let params: BashToolParameters;
    try {
      params = parseBashToolParameters(call.arguments);
    } catch (error) {
      return { output: `bash: invalid arguments (${errorMessage(error)})`, aborted: false };
    }
    const requestedTimeoutS = parseTimeoutSeconds(params.timeout_s, defaultTimeoutS);
    const remainingMs =
      config.maxDurationS === undefined ? undefined : config.maxDurationS * 1_000 - (now() - startedAt);
    const timeoutS =
      remainingMs === undefined
        ? requestedTimeoutS
        : parseTimeoutSeconds(
            Math.min(requestedTimeoutS, Math.max(1, Math.ceil(remainingMs / 1_000))),
            defaultTimeoutS,
          );
    const toolStartedAt = now();
    emit({ type: "tool_start", callId, command: params.command, timeoutS, description: params.description });
    let result: BashResult;
    try {
      result = await host.execBash({ command: params.command, timeoutS, signal });
    } catch (error) {
      result = signal.aborted
        ? { type: "aborted", output: "" }
        : { type: "exited", output: `bash: execution failed (${errorMessage(error)})`, exitCode: 1 };
    }
    const durationMs = now() - toolStartedAt;
    emit({ type: "tool_end", callId, result, durationMs });

    const fullOutputPath = store.saveToolOutput(turns, callIndex + 1, params.command, result.output);
    const shown = truncateMiddle(result.output, maxToolOutputChars, fullOutputPath);
    const body = shown.trim().length > 0 ? `${shown.replace(/\n+$/, "")}\n` : "";
    return {
      output: `${body}${bashStatusTail(result, durationMs)}`,
      aborted: result.type === "aborted",
    };
  };

  const finish = (status: SubzeroStopReason, summary: string): SubzeroResult => {
    if (status === "aborted" || status === "error") {
      items = repairToolPairs(items, "[harness] no result: the run ended before this tool call completed");
    }
    store.save(items);
    const result: SubzeroResult = {
      status,
      summary,
      usage: {
        ...usage,
        ...(costKnown ? { costUsd: totalCostUsd } : {}),
        turns,
        toolCalls,
        contextEdits,
        elapsedMs: now() - startedAt,
      },
      transcriptPath: store.transcriptPath,
    };
    emit({ type: "finished", status, summary });
    return result;
  };

  while (true) {
    if (signal.aborted) {
      return finish("aborted", "aborted by caller");
    }
    if (turns >= maxTurns) {
      return finish("max_turns", `max_turns=${maxTurns} reached`);
    }
    if (config.maxCostUsd !== undefined && costKnown && totalCostUsd >= config.maxCostUsd) {
      return finish("max_cost", `max_cost_usd=${config.maxCostUsd} reached`);
    }
    if (config.maxDurationS !== undefined && now() - startedAt >= config.maxDurationS * 1_000) {
      return finish("max_duration", `max_duration_s=${config.maxDurationS} reached`);
    }

    turns += 1;
    emit({ type: "turn_start", turn: turns });

    items = applyEditCheck(items, store.checkForEdit(items), "pre_turn");
    flushNotes();
    store.save(items);

    if (signal.aborted) {
      return finish("aborted", "aborted by caller");
    }

    const requestItems = [...items];
    let response: ModelResponse;
    try {
      response = await host.callModel({
        systemPrompt,
        items: requestItems,
        tools: [BASH_TOOL_SCHEMA],
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        return finish("aborted", "aborted by caller");
      }
      if (error instanceof ModelCallError && error.status === 400 && store.hasUnacceptedEdit()) {
        const detail = (error.body ?? error.message).slice(0, 1_500);
        const restored = store.restoreLastGood(
          `[harness] the API rejected your edited transcript (HTTP 400); the last accepted transcript was restored. Error: ${detail}`,
        );
        if (restored !== undefined) {
          items = restored;
          contextTokens = estimate(items);
          emit({ type: "context_revert", reason: detail });
          continue;
        }
      }
      return finish("error", errorMessage(error));
    }

    store.markAccepted(requestItems);
    const accounted = resolveUsageCost(response.usage, config.prices);
    usage = addUsage(usage, accounted);
    if (accounted.costUsd !== undefined) {
      costKnown = true;
      totalCostUsd += accounted.costUsd;
    }
    contextTokens = response.usage.inputTokens;

    if (response.type === "refusal") {
      return finish("refusal", response.reason);
    }

    const normalized = normalizeResponseItems(response.items, usedCallIds);
    const calls = normalized.items.filter(isToolCall);
    const replyText = extractAssistantText(normalized.items);

    if (calls.length === 0 && replyText.trim().length === 0 && response.type !== "incomplete") {
      emptyReplies += 1;
      if (emptyReplies >= MAX_EMPTY_REPLIES) {
        return finish(
          "error",
          "the model returned no assistant text or tool calls in 3 consecutive responses; no final answer was received",
        );
      }
      continue;
    }
    emptyReplies = 0;

    items.push(...normalized.items);
    if (replyText.length > 0) {
      emit({ type: "assistant_text", text: replyText });
    }
    if (response.type === "incomplete") {
      notes.push("[harness] the model response was cut off before completion.");
    }

    let abortedDuringTools = false;
    for (const [callIndex, call] of calls.entries()) {
      if (signal.aborted) {
        abortedDuringTools = true;
        items.push({ type: "tool_result", callId: call.callId, output: "[aborted before execution]" });
        continue;
      }
      toolCalls += 1;
      const execution = await executeBashCall(
        call,
        callIndex,
        normalized.malformedArguments.get(call.callId),
      );
      items.push({ type: "tool_result", callId: call.callId, output: execution.output });
      if (execution.aborted) {
        abortedDuringTools = true;
      }
      if (calls.length > 1 && callIndex < calls.length - 1 && !abortedDuringTools) {
        items = applyEditCheck(items, store.checkForEdit(items), "mid_turn");
        store.saveEditablePrefix(items);
      }
    }

    items = applyEditCheck(items, store.checkForEdit(items), "mid_turn");
    flushNotes();

    if (meterEnabled) {
      const snapshot: MeterSnapshot = {
        turn: turns,
        contextTokens,
        ...(host.route.contextWindow === undefined ? {} : { contextWindow: host.route.contextWindow }),
        inputTokens: usage.inputTokens,
        cachedInputTokens: usage.cachedInputTokens,
        outputTokens: usage.outputTokens,
        ...(costKnown ? { costUsd: totalCostUsd } : {}),
        elapsedMs: now() - startedAt,
        contextEdits,
        tokensSinceLastEdit: contextEdits > 0 ? Math.max(0, contextTokens - tokensAtLastEdit) : 0,
      };
      const line = formatMeter(snapshot);
      emit({ type: "meter", line, snapshot });
      items.push({ type: "message", role: "user", content: line });
    }

    store.save(items);

    if (abortedDuringTools || signal.aborted) {
      return finish("aborted", "aborted by caller");
    }
    if (calls.length === 0 && response.type !== "incomplete") {
      return finish("completed", replyText);
    }
    if (config.maxDurationS !== undefined && now() - startedAt >= config.maxDurationS * 1_000) {
      return finish("max_duration", `max_duration_s=${config.maxDurationS} reached`);
    }
  }
}
