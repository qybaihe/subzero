import { ModelCallError } from "@subzero/core";
import type { ModelRequest, ModelResponse, TokenUsage, TranscriptItem } from "@subzero/core";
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

const AnthropicStreamEventSchema = z.object({
  type: z.string(),
  index: z.number().int().nonnegative().optional(),
  message: z
    .object({
      usage: AnthropicUsageSchema.optional(),
    })
    .optional(),
  content_block: AnthropicBlockSchema.optional(),
  delta: z
    .object({
      type: z.string().optional(),
      text: z.string().optional(),
      partial_json: z.string().optional(),
      stop_reason: z.string().nullable().optional(),
    })
    .optional(),
  usage: AnthropicUsageSchema.optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .optional(),
});

type AnthropicUsage = z.infer<typeof AnthropicUsageSchema>;
type AnthropicBlock = z.infer<typeof AnthropicBlockSchema>;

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

export function toAnthropicMessages(items: readonly TranscriptItem[]): readonly AnthropicWireMessage[] {
  const messages: AnthropicWireMessage[] = [];

  const pushUserParts = (parts: readonly AnthropicUserPart[]): void => {
    if (parts.length === 0) {
      return;
    }
    const last = messages.at(-1);
    if (last !== undefined && last.role === "user" && Array.isArray(last.content)) {
      messages[messages.length - 1] = { role: "user", content: [...last.content, ...parts] };
    } else {
      messages.push({ role: "user", content: parts });
    }
  };

  const pushAssistantParts = (parts: readonly AnthropicAssistantPart[]): void => {
    if (parts.length === 0) {
      return;
    }
    const last = messages.at(-1);
    if (last !== undefined && last.role === "assistant" && Array.isArray(last.content)) {
      messages[messages.length - 1] = { role: "assistant", content: [...last.content, ...parts] };
    } else {
      messages.push({ role: "assistant", content: parts });
    }
  };

  for (const item of items) {
    switch (item.type) {
      case "message":
        if (item.role === "assistant") {
          const text = messageText(item.content);
          pushAssistantParts(text.length > 0 ? [{ type: "text", text }] : []);
        } else if (typeof item.content === "string" || messageImages(item.content).length === 0) {
          const text = messageText(item.content);
          const last = messages.at(-1);
          if (text.length > 0) {
            if (last !== undefined && last.role === "user" && Array.isArray(last.content)) {
              pushUserParts([{ type: "text", text }]);
            } else if (last !== undefined && last.role === "user") {
              messages[messages.length - 1] = { role: "user", content: `${last.content}\n${text}` };
            } else {
              messages.push({ role: "user", content: text });
            }
          }
        } else {
          const parts: AnthropicUserPart[] = [];
          for (const part of item.content) {
            switch (part.type) {
              case "text":
                parts.push({ type: "text", text: part.text });
                break;
              case "image":
                parts.push({
                  type: "image",
                  source: { type: "base64", media_type: part.mimeType, data: part.dataBase64 },
                });
                break;
              default: {
                const _exhaustive: never = part;
                return _exhaustive;
              }
            }
          }
          pushUserParts(parts);
        }
        break;
      case "tool_call":
        pushAssistantParts([
          {
            type: "tool_use",
            id: item.callId,
            name: item.name,
            input: parseToolInput(item.arguments),
          },
        ]);
        break;
      case "tool_result":
        pushUserParts([{ type: "tool_result", tool_use_id: item.callId, content: item.output }]);
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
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

function blocksToResponse(
  blocks: readonly AnthropicBlock[],
  stopReason: string | undefined,
  usage: TokenUsage,
): ModelResponse {
  const items: TranscriptItem[] = [];
  let refusal = "";
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (block.text !== undefined && block.text.length > 0) {
          items.push({ type: "message", role: "assistant", content: block.text });
        }
        break;
      case "tool_use":
        if (block.id !== undefined && block.name !== undefined) {
          items.push({
            type: "tool_call",
            callId: block.id,
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          });
        }
        break;
      case "refusal":
        refusal += block.text ?? "";
        break;
      default:
        break;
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

function pendingToBlock(block: PendingBlock): AnthropicBlock | undefined {
  switch (block.kind) {
    case "text":
      return { type: "text", text: block.text };
    case "tool_use": {
      let input: unknown = {};
      if (block.json.trim().length > 0) {
        try {
          input = JSON.parse(block.json);
        } catch {
          input = {};
        }
      }
      return { type: "tool_use", id: block.id, name: block.name, input };
    }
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
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal);
  if (payload.kind === "json") {
    const parsed = parseProviderJson(AnthropicMessageResponseSchema, payload.value, "anthropic");
    return blocksToResponse(parsed.content, parsed.stop_reason ?? undefined, toUsage(parsed.usage));
  }

  const pending = new Map<number, PendingBlock>();
  let stopReason: string | undefined;
  let usage = emptyTokenUsage();

  for await (const event of payload.events) {
    const parsed = parseSseJson(AnthropicStreamEventSchema, event.data, "anthropic");
    switch (parsed.type) {
      case "message_start":
        usage = toUsage(parsed.message?.usage);
        break;
      case "content_block_start":
        if (parsed.index !== undefined && parsed.content_block !== undefined) {
          const block = parsed.content_block;
          if (block.type === "text") {
            pending.set(parsed.index, { kind: "text", text: block.text ?? "" });
          } else if (block.type === "tool_use") {
            pending.set(parsed.index, {
              kind: "tool_use",
              id: block.id ?? "",
              name: block.name ?? "",
              json: "",
            });
          } else {
            pending.set(parsed.index, { kind: "other" });
          }
        }
        break;
      case "content_block_delta":
        if (parsed.index !== undefined) {
          const current = pending.get(parsed.index);
          if (current?.kind === "text" && parsed.delta?.type === "text_delta") {
            current.text += parsed.delta.text ?? "";
          } else if (current?.kind === "tool_use" && parsed.delta?.type === "input_json_delta") {
            current.json += parsed.delta.partial_json ?? "";
          }
        }
        break;
      case "message_delta":
        if (parsed.delta?.stop_reason !== undefined && parsed.delta.stop_reason !== null) {
          stopReason = parsed.delta.stop_reason;
        }
        if (parsed.usage !== undefined) {
          usage = {
            inputTokens: usage.inputTokens + (parsed.usage.input_tokens ?? 0),
            cachedInputTokens: usage.cachedInputTokens + (parsed.usage.cache_read_input_tokens ?? 0),
            cacheWriteTokens: usage.cacheWriteTokens + (parsed.usage.cache_creation_input_tokens ?? 0),
            outputTokens: parsed.usage.output_tokens,
          };
        }
        break;
      case "error":
        throw new ModelCallError(`anthropic stream error: ${parsed.error?.message ?? "unknown error"}`);
      default:
        break;
    }
  }

  const blocks: AnthropicBlock[] = [];
  for (const [, block] of [...pending.entries()].sort(([left], [right]) => left - right)) {
    const converted = pendingToBlock(block);
    if (converted !== undefined) {
      blocks.push(converted);
    }
  }
  return blocksToResponse(blocks, stopReason, usage);
}
