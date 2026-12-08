import { ModelCallError } from "@subzero/core";
import type { ContentPart, ModelRequest, ModelResponse, TokenUsage, TranscriptItem } from "@subzero/core";
import { z } from "zod";
import { buildEndpoint } from "../config.js";
import type { ResolvedModelConfig } from "../config.js";
import { postModelRequest, readModelPayload } from "../http.js";
import type { FetchLike } from "../http.js";
import {
  emptyTokenUsage,
  messageImages,
  messageText,
  parseProviderJson,
  parseSseJson,
  parseToolInput,
} from "./shared.js";

const ANTHROPIC_VERSION = "2023-06-01";

const AnthropicUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().default(0),
  output_tokens: z.number().int().nonnegative().default(0),
  cache_read_input_tokens: z.number().int().nonnegative().nullable().optional(),
  cache_creation_input_tokens: z.number().int().nonnegative().nullable().optional(),
});

const AnthropicBlockSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z.unknown().optional(),
});

const AnthropicMessageResponseSchema = z.object({
  content: z.array(AnthropicBlockSchema).default([]),
  stop_reason: z.string().nullable().optional(),
  usage: AnthropicUsageSchema.optional(),
});

const AnthropicDeltaSchema = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  partial_json: z.string().optional(),
  stop_reason: z.string().nullable().optional(),
});

const AnthropicStreamEventSchema = z.object({
  type: z.string(),
  index: z.number().int().nonnegative().optional(),
  message: z
    .object({
      usage: AnthropicUsageSchema.optional(),
    })
    .optional(),
  content_block: AnthropicBlockSchema.optional(),
  delta: AnthropicDeltaSchema.optional(),
  usage: AnthropicUsageSchema.optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .optional(),
});

type AnthropicUsage = z.infer<typeof AnthropicUsageSchema>;
type AnthropicBlock = z.infer<typeof AnthropicBlockSchema>;
type AnthropicDelta = z.infer<typeof AnthropicDeltaSchema>;
type AnthropicStreamEvent = z.infer<typeof AnthropicStreamEventSchema>;

type AnthropicUserPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "image";
      readonly source: {
        readonly type: "base64";
        readonly media_type: string;
        readonly data: string;
      };
    }
  | { readonly type: "tool_result"; readonly tool_use_id: string; readonly content: string };

type AnthropicAssistantPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "tool_use";
      readonly id: string;
      readonly name: string;
      readonly input: unknown;
    };

type AnthropicWireMessage =
  | { readonly role: "user"; readonly content: string | readonly AnthropicUserPart[] }
  | { readonly role: "assistant"; readonly content: string | readonly AnthropicAssistantPart[] };

function toAnthropicUserPart(part: ContentPart): AnthropicUserPart {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "image":
      return {
        type: "image",
        source: { type: "base64", media_type: part.mimeType, data: part.dataBase64 },
      };
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function asUserParts(content: string | readonly AnthropicUserPart[]): AnthropicUserPart[] {
  if (typeof content === "string") {
    return content.length > 0 ? [{ type: "text", text: content }] : [];
  }
  return [...content];
}

function pushUserParts(messages: AnthropicWireMessage[], parts: readonly AnthropicUserPart[]): void {
  if (parts.length === 0) {
    return;
  }
  const last = messages.at(-1);
  if (last !== undefined && last.role === "user") {
    messages[messages.length - 1] = { role: "user", content: [...asUserParts(last.content), ...parts] };
  } else {
    messages.push({ role: "user", content: [...parts] });
  }
}

function pushUserText(messages: AnthropicWireMessage[], text: string): void {
  if (text.length === 0) {
    return;
  }
  const last = messages.at(-1);
  if (last !== undefined && last.role === "user" && typeof last.content === "string") {
    messages[messages.length - 1] = { role: "user", content: `${last.content}\n${text}` };
    return;
  }
  if (last !== undefined && last.role === "user") {
    pushUserParts(messages, [{ type: "text", text }]);
    return;
  }
  messages.push({ role: "user", content: text });
}

function pushAssistantParts(messages: AnthropicWireMessage[], parts: readonly AnthropicAssistantPart[]): void {
  if (parts.length === 0) {
    return;
  }
  const last = messages.at(-1);
  if (last !== undefined && last.role === "assistant" && Array.isArray(last.content)) {
    messages[messages.length - 1] = { role: "assistant", content: [...last.content, ...parts] };
  } else {
    messages.push({ role: "assistant", content: [...parts] });
  }
}

function appendAnthropicItem(messages: AnthropicWireMessage[], item: TranscriptItem): void {
  switch (item.type) {
    case "message":
      if (item.role === "assistant") {
        const text = messageText(item.content);
        pushAssistantParts(messages, text.length > 0 ? [{ type: "text", text }] : []);
      } else if (typeof item.content === "string" || messageImages(item.content).length === 0) {
        pushUserText(messages, messageText(item.content));
      } else {
        pushUserParts(messages, item.content.map(toAnthropicUserPart));
      }
      break;
    case "tool_call":
      pushAssistantParts(messages, [
        {
          type: "tool_use",
          id: item.callId,
          name: item.name,
          input: parseToolInput(item.arguments),
        },
      ]);
      break;
    case "tool_result":
      pushUserParts(messages, [{ type: "tool_result", tool_use_id: item.callId, content: item.output }]);
      break;
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

export function toAnthropicMessages(items: readonly TranscriptItem[]): readonly AnthropicWireMessage[] {
  const messages: AnthropicWireMessage[] = [];
  for (const item of items) {
    appendAnthropicItem(messages, item);
  }
  return messages;
}

function toUsage(usage: AnthropicUsage | undefined): TokenUsage {
  if (usage === undefined) {
    return emptyTokenUsage();
  }
  const cachedInputTokens = usage.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = usage.cache_creation_input_tokens ?? 0;
  return {
    inputTokens: usage.input_tokens + cachedInputTokens + cacheWriteTokens,
    cachedInputTokens,
    cacheWriteTokens,
    outputTokens: usage.output_tokens,
  };
}

function blockToTranscriptItem(block: AnthropicBlock): TranscriptItem | undefined {
  switch (block.type) {
    case "text":
      return block.text !== undefined && block.text.length > 0
        ? { type: "message", role: "assistant", content: block.text }
        : undefined;
    case "tool_use":
      return block.id !== undefined && block.name !== undefined
        ? {
            type: "tool_call",
            callId: block.id,
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          }
        : undefined;
    default:
      return undefined;
  }
}

function blocksToResponse(
  blocks: readonly AnthropicBlock[],
  stopReason: string | undefined,
  usage: TokenUsage,
): ModelResponse {
  const items: TranscriptItem[] = [];
  let refusal = "";
  for (const block of blocks) {
    if (block.type === "refusal") {
      refusal += block.text ?? "";
      continue;
    }
    const item = blockToTranscriptItem(block);
    if (item !== undefined) {
      items.push(item);
    }
  }
  if (stopReason === "refusal" || refusal.length > 0) {
    return {
      type: "refusal",
      reason: refusal.length > 0 ? refusal : "refusal",
      items,
      usage,
    };
  }
  if (stopReason === "max_tokens") {
    return { type: "incomplete", items, usage };
  }
  return { type: "completed", items, usage };
}

type PendingBlock =
  | { kind: "text"; text: string }
  | { kind: "tool_use"; id: string; name: string; json: string }
  | { kind: "other" };

function startPendingBlock(block: AnthropicBlock): PendingBlock {
  if (block.type === "text") {
    return { kind: "text", text: block.text ?? "" };
  }
  if (block.type === "tool_use") {
    return { kind: "tool_use", id: block.id ?? "", name: block.name ?? "", json: "" };
  }
  return { kind: "other" };
}

function applyContentDelta(current: PendingBlock | undefined, delta: AnthropicDelta | undefined): void {
  if (current?.kind === "text" && delta?.type === "text_delta") {
    current.text += delta.text ?? "";
  } else if (current?.kind === "tool_use" && delta?.type === "input_json_delta") {
    current.json += delta.partial_json ?? "";
  }
}

function mergeStreamUsage(current: TokenUsage, usage: AnthropicUsage): TokenUsage {
  return {
    inputTokens: current.inputTokens + usage.input_tokens,
    cachedInputTokens: current.cachedInputTokens + (usage.cache_read_input_tokens ?? 0),
    cacheWriteTokens: current.cacheWriteTokens + (usage.cache_creation_input_tokens ?? 0),
    outputTokens: usage.output_tokens,
  };
}

interface AnthropicStreamState {
  readonly pending: Map<number, PendingBlock>;
  stopReason: string | undefined;
  usage: TokenUsage;
}

function applyStreamEvent(state: AnthropicStreamState, event: AnthropicStreamEvent): void {
  switch (event.type) {
    case "message_start":
      state.usage = toUsage(event.message?.usage);
      break;
    case "content_block_start":
      if (event.index !== undefined && event.content_block !== undefined) {
        state.pending.set(event.index, startPendingBlock(event.content_block));
      }
      break;
    case "content_block_delta":
      if (event.index !== undefined) {
        applyContentDelta(state.pending.get(event.index), event.delta);
      }
      break;
    case "message_delta":
      if (event.delta?.stop_reason !== undefined && event.delta.stop_reason !== null) {
        state.stopReason = event.delta.stop_reason;
      }
      if (event.usage !== undefined) {
        state.usage = mergeStreamUsage(state.usage, event.usage);
      }
      break;
    case "error":
      throw new ModelCallError(`anthropic stream error: ${event.error?.message ?? "unknown error"}`);
    default:
      break;
  }
}

function pendingToBlock(block: PendingBlock): AnthropicBlock | undefined {
  switch (block.kind) {
    case "text":
      return { type: "text", text: block.text };
    case "tool_use":
      return { type: "tool_use", id: block.id, name: block.name, input: parseToolInput(block.json) };
    case "other":
      return undefined;
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
}

export async function callAnthropic(
  config: ResolvedModelConfig,
  request: ModelRequest,
  fetchImpl?: FetchLike,
): Promise<ModelResponse> {
  const endpoint = buildEndpoint(config.apiBase, "messages");
  const headers: Record<string, string> = { "anthropic-version": ANTHROPIC_VERSION };
  if (config.apiKey !== undefined) {
    headers["x-api-key"] = config.apiKey;
  }
  const response = await postModelRequest({
    endpoint,
    headers,
    body: {
      model: config.model,
      system: request.systemPrompt,
      max_tokens: config.maxTokens,
      messages: toAnthropicMessages(request.items),
      tools: request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters,
      })),
      tool_choice: { type: "auto" },
      stream: config.stream,
    },
    signal: request.signal,
    maxRetries: config.maxRetries,
    retryBaseMs: config.retryBaseMs,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal, config.streamIdleTimeoutMs);
  if (payload.kind === "json") {
    const parsed = parseProviderJson(AnthropicMessageResponseSchema, payload.value, "anthropic");
    return blocksToResponse(parsed.content, parsed.stop_reason ?? undefined, toUsage(parsed.usage));
  }

  const state: AnthropicStreamState = {
    pending: new Map<number, PendingBlock>(),
    stopReason: undefined,
    usage: emptyTokenUsage(),
  };

  for await (const event of payload.events) {
    applyStreamEvent(state, parseSseJson(AnthropicStreamEventSchema, event.data, "anthropic"));
  }

  const blocks: AnthropicBlock[] = [];
  for (const [, block] of [...state.pending.entries()].sort(([left], [right]) => left - right)) {
    const converted = pendingToBlock(block);
    if (converted !== undefined) {
      blocks.push(converted);
    }
  }
  return blocksToResponse(blocks, state.stopReason, state.usage);
}
