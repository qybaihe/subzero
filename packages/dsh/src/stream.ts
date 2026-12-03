import type { ContentBlock, FinishReason, StreamChunk, TokenUsage as DshTokenUsage } from "@deepseek-ai/dsh-llm";
import { ModelCallError } from "@subzero/core";
import type { ModelResponse, TokenUsage, TranscriptItem } from "@subzero/core";
import { parseToolCallId } from "./ids.js";

interface PartialBlock {
  readonly blockType: string;
  text: string;
  toolCallId?: string;
  toolCallName?: string;
  toolCallArguments: string;
  block?: ContentBlock;
}

function ensurePartial(partials: Map<number, PartialBlock>, order: number[], index: number, blockType: string): PartialBlock {
  const existing = partials.get(index);
  if (existing !== undefined) {
    return existing;
  }
  const created: PartialBlock = { blockType, text: "", toolCallArguments: "" };
  partials.set(index, created);
  order.push(index);
  return created;
}

function assembleBlock(partial: PartialBlock, index: number): ContentBlock {
  if (partial.block !== undefined) {
    return partial.block;
  }
  switch (partial.blockType) {
    case "text":
      return { type: "text", text: partial.text };
    case "reasoning":
      return { type: "reasoning", text: partial.text };
    case "tool-call":
      return {
        type: "tool-call",
        id: parseToolCallId(partial.toolCallId ?? `call-${index}`),
        name: partial.toolCallName ?? "",
        arguments: partial.toolCallArguments,
      };
    default:
      throw new ModelCallError(`subzero: cannot assemble incomplete block of type "${partial.blockType}"`, {
        code: "MALFORMED_RESPONSE",
      });
  }
}

export function dshUsageToSubzero(usage: DshTokenUsage | undefined): TokenUsage {
  if (usage === undefined) {
    return { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };
  }
  const cachedInputTokens = usage.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
  const inputTokens =
    usage.totalTokens === undefined
      ? usage.inputTokens + cachedInputTokens + cacheWriteTokens
      : Math.max(0, usage.totalTokens - usage.outputTokens);
  return {
    inputTokens,
    cachedInputTokens,
    cacheWriteTokens,
    outputTokens: usage.outputTokens,
  };
}

function blocksToTranscriptItems(blocks: readonly ContentBlock[]): TranscriptItem[] {
  const toolCalls: TranscriptItem[] = [];
  const textChunks: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (block.text.length > 0) {
          textChunks.push(block.text);
        }
        break;
      case "tool-call":
        toolCalls.push({
          type: "tool_call",
          callId: block.id,
          name: block.name,
          arguments: block.arguments,
        });
        break;
      default:
        break;
    }
  }
  const assistantItems: TranscriptItem[] =
    textChunks.length === 0 ? [] : [{ type: "message", role: "assistant", content: textChunks.join("\n") }];
  return [...assistantItems, ...toolCalls];
}

export async function collectModelResponse(
  stream: AsyncIterable<StreamChunk>,
  signal: AbortSignal,
): Promise<ModelResponse> {
  const partials = new Map<number, PartialBlock>();
  const order: number[] = [];
  let usage: DshTokenUsage | undefined;
  let finish: FinishReason = { kind: "stop" };

  for await (const chunk of stream) {
    if (signal.aborted) {
      throw new ModelCallError("subzero: model call aborted", { code: "ABORTED" });
    }
    switch (chunk.type) {
      case "block-start":
        ensurePartial(partials, order, chunk.index, chunk.blockType);
        break;
      case "text-delta":
      case "reasoning-delta": {
        const partial = ensurePartial(partials, order, chunk.index, chunk.type === "text-delta" ? "text" : "reasoning");
        if (partial.block === undefined) {
          partial.text += chunk.text;
        }
        break;
      }
      case "tool-call-delta": {
        const partial = ensurePartial(partials, order, chunk.index, "tool-call");
        if (partial.block === undefined) {
          partial.toolCallId = chunk.id;
          if (chunk.name !== undefined) {
            partial.toolCallName = chunk.name;
          }
          partial.toolCallArguments += chunk.argumentsDelta;
        }
        break;
      }
      case "block-end": {
        const partial = ensurePartial(partials, order, chunk.index, chunk.block.type);
        if (partial.block === undefined) {
          partial.block = chunk.block;
        }
        break;
      }
      case "usage":
        usage = chunk.usage;
        break;
      case "finish":
        finish = chunk.reason;
        break;
      default: {
        const _exhaustive: never = chunk;
        return _exhaustive;
      }
    }
  }

  switch (finish.kind) {
    case "error":
    case "aborted":
      throw new ModelCallError(finish.failure.message, {
        ...(finish.failure.status === undefined ? {} : { status: finish.failure.status }),
        code: finish.failure.code,
      });
    case "stop":
    case "tool-calls":
    case "max-tokens":
      break;
    default:
      throw new ModelCallError(`subzero: unrecognized model finish reason "${String(finish)}"`, {
        code: "UNKNOWN",
      });
  }

  const assembled = order.map((index) => {
    const partial = partials.get(index);
    if (partial === undefined) {
      throw new ModelCallError("subzero: missing stream partial block", { code: "MALFORMED_RESPONSE" });
    }
    return assembleBlock(partial, index);
  });
  const kept = finish.kind === "max-tokens" ? assembled.filter((block) => block.type !== "tool-call") : assembled;
  return {
    type: finish.kind === "max-tokens" ? "incomplete" : "completed",
    items: blocksToTranscriptItems(kept),
    usage: dshUsageToSubzero(usage),
  };
}
