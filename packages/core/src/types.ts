import type { BashToolParametersSchema, TranscriptItem } from "./schema.js";
import type { z } from "zod";

export type CallId = string & { readonly __brand: "CallId" };
export type TimeoutSeconds = number & { readonly __brand: "TimeoutSeconds" };

export function isCallId(value: string): value is CallId {
  return value.trim().length > 0;
}

export function parseCallId(value: string): CallId {
  if (!isCallId(value)) {
    throw new Error("callId must be a non-empty string");
  }
  return value;
}

export function isTimeoutSeconds(value: number): value is TimeoutSeconds {
  return Number.isInteger(value) && value >= 1 && value <= 86400;
}

export function parseTimeoutSeconds(value: unknown, fallback: TimeoutSeconds): TimeoutSeconds {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !isTimeoutSeconds(value)) {
    throw new RangeError("timeout_s must be an integer between 1 and 86400 seconds");
  }
  return value;
}

export type Seconds = TimeoutSeconds;

export interface BashToolSchema {
  readonly type: "function";
  readonly name: "bash";
  readonly description: string;
  readonly parameters: {
    readonly type: "object";
    readonly properties: {
      readonly command: { readonly type: "string" };
      readonly timeout_s: {
        readonly type: "integer";
        readonly minimum: 1;
        readonly maximum: 86400;
        readonly description: string;
      };
      readonly description: { readonly type: "string"; readonly description: string };
    };
    readonly required: readonly ["command", "description"];
    readonly additionalProperties: false;
  };
}

export type BashToolParameters = z.infer<typeof BashToolParametersSchema>;

export type ReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelRoute {
  readonly provider: string;
  readonly model: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly contextWindow?: number;
}

/** USD per 1M tokens. */
export interface ModelPrices {
  readonly input: number;
  readonly cachedInput: number;
  readonly cacheWrite?: number;
  readonly output: number;
}

export interface TokenUsage {
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
  readonly costUsd?: number;
}

export interface ModelRequest {
  readonly systemPrompt: string;
  readonly items: readonly TranscriptItem[];
  readonly tools: readonly [BashToolSchema];
  readonly signal: AbortSignal;
}

interface ModelResponseBase {
  readonly items: readonly TranscriptItem[];
  readonly usage: TokenUsage;
}

export type ModelResponse =
  | (ModelResponseBase & { readonly type: "completed" | "incomplete" })
  | (ModelResponseBase & { readonly type: "refusal"; readonly reason: string });

export type BashResult =
  | { readonly type: "exited"; readonly output: string; readonly exitCode: number }
  | { readonly type: "timed_out"; readonly output: string; readonly timeoutS: TimeoutSeconds }
  | { readonly type: "aborted"; readonly output: string };

export type SubzeroPolicy =
  | { readonly mode: "always" }
  | { readonly mode: "never" }
  | {
      readonly mode: "auto";
      readonly allowedModels?: readonly string[];
      readonly deniedModels?: readonly string[];
    };

export interface SubzeroConfig {
  readonly workdir: string;
  readonly sessionDir: string;
  readonly defaultTimeoutS?: TimeoutSeconds;
  readonly maxDurationS?: TimeoutSeconds;
  readonly maxTurns?: number;
  readonly maxCostUsd?: number;
  readonly maxToolOutputChars?: number;
  readonly meter?: boolean;
  readonly prices?: ModelPrices;
  readonly policy?: SubzeroPolicy;
}

export type PolicyDecision =
  | { readonly use: true; readonly reason: string }
  | { readonly use: false; readonly reason: string };

export interface MeterSnapshot {
  readonly turn: number;
  readonly contextTokens: number;
  readonly contextWindow?: number;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly costUsd?: number;
  readonly elapsedMs: number;
  readonly contextEdits: number;
  readonly tokensSinceLastEdit: number;
}

export type ContextEditTiming = "pre_turn" | "mid_turn";

export type SubzeroStopReason =
  | "completed"
  | "aborted"
  | "max_turns"
  | "max_cost"
  | "max_duration"
  | "refusal"
  | "error"
  | "bypassed_policy";

export type SubzeroEvent =
  | { readonly type: "turn_start"; readonly turn: number }
  | { readonly type: "assistant_text"; readonly text: string }
  | {
      readonly type: "tool_start";
      readonly callId: CallId;
      readonly command: string;
      readonly timeoutS: TimeoutSeconds;
      readonly description?: string;
    }
  | {
      readonly type: "tool_end";
      readonly callId: CallId;
      readonly result: BashResult;
      readonly durationMs: number;
    }
  | {
      readonly type: "context_edit";
      readonly when: ContextEditTiming;
      readonly beforeItems: number;
      readonly afterItems: number;
      readonly beforeTokens: number;
      readonly afterTokens: number;
    }
  | { readonly type: "context_revert"; readonly reason: string }
  | { readonly type: "meter"; readonly line: string; readonly snapshot: MeterSnapshot }
  | { readonly type: "finished"; readonly status: SubzeroStopReason; readonly summary: string };

export interface SubzeroRunStats {
  readonly turns: number;
  readonly toolCalls: number;
  readonly contextEdits: number;
  readonly elapsedMs: number;
}

export interface SubzeroResult {
  readonly status: SubzeroStopReason;
  readonly summary: string;
  readonly usage: TokenUsage & SubzeroRunStats;
  readonly transcriptPath: string;
}

export interface SubzeroRunOptions {
  readonly host: SubzeroHost;
  readonly config: SubzeroConfig;
  readonly task: string;
  readonly signal?: AbortSignal;
  readonly onEvent?: (event: SubzeroEvent) => void;
}

export interface SubzeroHost {
  readonly route: ModelRoute;
  callModel(request: ModelRequest): Promise<ModelResponse>;
  execBash(request: BashRequest): Promise<BashResult>;
  estimateTokens?(items: readonly TranscriptItem[]): number;
  now?(): number;
}

export interface BashRequest {
  readonly command: string;
  readonly timeoutS: TimeoutSeconds;
  readonly signal: AbortSignal;
}
