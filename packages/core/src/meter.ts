import type { TranscriptItem } from "./schema.js";
import type { MeterSnapshot, ModelPrices, TokenUsage } from "./types.js";

export const IMAGE_TOKEN_ESTIMATE = 1_024;
export const CHARS_PER_TOKEN = 4;

export function emptyUsage(): TokenUsage {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
  };
}

export function addUsage(total: TokenUsage, delta: TokenUsage): TokenUsage {
  const costUsd =
    total.costUsd !== undefined || delta.costUsd !== undefined
      ? (total.costUsd ?? 0) + (delta.costUsd ?? 0)
      : undefined;
  return {
    inputTokens: total.inputTokens + delta.inputTokens,
    cachedInputTokens: total.cachedInputTokens + delta.cachedInputTokens,
    cacheWriteTokens: total.cacheWriteTokens + delta.cacheWriteTokens,
    outputTokens: total.outputTokens + delta.outputTokens,
    ...(costUsd === undefined ? {} : { costUsd }),
  };
}

export function computeCostUsd(usage: TokenUsage, prices: ModelPrices): number {
  const uncachedInput = Math.max(0, usage.inputTokens - usage.cachedInputTokens - usage.cacheWriteTokens);
  const cacheWriteRate = prices.cacheWrite ?? prices.input;
  const perMillion =
    uncachedInput * prices.input +
    usage.cachedInputTokens * prices.cachedInput +
    usage.cacheWriteTokens * cacheWriteRate +
    usage.outputTokens * prices.output;
  return perMillion / 1_000_000;
}

export function resolveUsageCost(usage: TokenUsage, prices?: ModelPrices): TokenUsage {
  if (usage.costUsd !== undefined) {
    return usage;
  }
  if (prices === undefined) {
    return usage;
  }
  return { ...usage, costUsd: computeCostUsd(usage, prices) };
}

function measureMessageContent(content: Extract<TranscriptItem, { type: "message" }>["content"]): {
  chars: number;
  images: number;
} {
  if (typeof content === "string") {
    return { chars: content.length, images: 0 };
  }
  let chars = 0;
  let images = 0;
  for (const part of content) {
    switch (part.type) {
      case "text":
        chars += part.text.length;
        break;
      case "image":
        images += 1;
        break;
      default: {
        const _exhaustive: never = part;
        return _exhaustive;
      }
    }
  }
  return { chars, images };
}

function measureTranscriptText(items: readonly TranscriptItem[]): { chars: number; images: number } {
  let chars = 0;
  let images = 0;
  for (const item of items) {
    switch (item.type) {
      case "message": {
        const measured = measureMessageContent(item.content);
        chars += measured.chars;
        images += measured.images;
        break;
      }
      case "tool_call":
        chars += item.callId.length + item.name.length + item.arguments.length;
        break;
      case "tool_result":
        chars += item.callId.length + item.output.length;
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }
  return { chars, images };
}

export function estimateTranscriptTokens(items: readonly TranscriptItem[]): number {
  const measured = measureTranscriptText(items);
  return Math.ceil(measured.chars / CHARS_PER_TOKEN) + measured.images * IMAGE_TOKEN_ESTIMATE;
}

export function estimateTokensAfterEdit(
  beforeTokens: number,
  beforeItems: readonly TranscriptItem[],
  afterItems: readonly TranscriptItem[],
  estimate?: (items: readonly TranscriptItem[]) => number,
): number {
  const before = measureTranscriptText(beforeItems);
  const after = measureTranscriptText(afterItems);
  if (beforeTokens <= 0 || before.chars <= 0) {
    return (estimate ?? estimateTranscriptTokens)(afterItems);
  }
  const beforeTextTokens = Math.max(beforeTokens - before.images * IMAGE_TOKEN_ESTIMATE, 0);
  const scaledText = Math.round((beforeTextTokens * after.chars) / before.chars);
  return scaledText + after.images * IMAGE_TOKEN_ESTIMATE;
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function formatMeter(snapshot: MeterSnapshot): string {
  const window = snapshot.contextWindow !== undefined && snapshot.contextWindow > 0
    ? ` / ${formatCount(snapshot.contextWindow)}`
    : "";
  const cost = snapshot.costUsd !== undefined ? ` | $${snapshot.costUsd.toFixed(2)}` : "";
  const minutes = (snapshot.elapsedMs / 60_000).toFixed(1);
  const base = `[harness] turn ${snapshot.turn} | context ${formatCount(snapshot.contextTokens)}${window} tokens | total in ${formatCount(snapshot.inputTokens)} (cached ${formatCount(snapshot.cachedInputTokens)}) out ${formatCount(snapshot.outputTokens)}${cost} | ${minutes} min elapsed`;
  if (snapshot.contextEdits <= 0) {
    return base;
  }
  return `${base} | context edits ${snapshot.contextEdits} (${formatCount(snapshot.tokensSinceLastEdit)} tokens since last edit)`;
}
