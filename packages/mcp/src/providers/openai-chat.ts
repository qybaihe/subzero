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
  toDataUrl,
} from "./shared.js";

const ChatToolCallSchema = z.object({
  id: z.string().min(1),
  type: z.literal("function").optional(),
  function: z.object({
    name: z.string().min(1),
    arguments: z.string(),
  }),
});

const ChatMessageSchema = z.object({
  content: z.string().nullable().optional(),
  refusal: z.string().nullable().optional(),
  tool_calls: z.array(ChatToolCallSchema).optional(),
});

const ChatUsageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative().default(0),
  completion_tokens: z.number().int().nonnegative().default(0),
  prompt_tokens_details: z
    .object({
      cached_tokens: z.number().int().nonnegative().optional(),
    })
    .nullable()
    .optional(),
});

const ChatCompletionResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: ChatMessageSchema,
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: ChatUsageSchema.nullable().optional(),
});

const ChatStreamChunkSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullable().optional(),
            refusal: z.string().nullable().optional(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number().int().nonnegative(),
                  id: z.string().optional(),
                  function: z
                    .object({
                      name: z.string().optional(),
                      arguments: z.string().optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .optional(),
  usage: ChatUsageSchema.nullable().optional(),
});

type ChatToolCall = z.infer<typeof ChatToolCallSchema>;
type ChatUsage = z.infer<typeof ChatUsageSchema>;

type ChatContentPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image_url"; readonly image_url: { readonly url: string } };

type ChatWireMessage =
  | { readonly role: "system"; readonly content: string }
  | { readonly role: "user"; readonly content: string | readonly ChatContentPart[] }
  | { readonly role: "assistant"; readonly content: string | null; readonly tool_calls?: readonly ChatToolCall[] }
  | { readonly role: "tool"; readonly tool_call_id: string; readonly content: string };

export function toChatMessages(systemPrompt: string, items: readonly TranscriptItem[]): readonly ChatWireMessage[] {
  const messages: ChatWireMessage[] = [{ role: "system", content: systemPrompt }];
  let assistantText = "";
  let assistantCalls: ChatToolCall[] = [];

  const flushAssistant = (): void => {
    if (assistantCalls.length > 0) {
      messages.push({
        role: "assistant",
        content: assistantText.length > 0 ? assistantText : null,
        tool_calls: assistantCalls,
      });
    } else if (assistantText.length > 0) {
      messages.push({ role: "assistant", content: assistantText });
    }
    assistantText = "";
    assistantCalls = [];
  };

  for (const item of items) {
    switch (item.type) {
      case "message":
        if (item.role === "assistant") {
          if (assistantCalls.length > 0) {
            flushAssistant();
          }
          const text = messageText(item.content);
          assistantText = assistantText.length > 0 ? `${assistantText}\n${text}` : text;
        } else {
          flushAssistant();
          const images = messageImages(item.content);
          if (typeof item.content === "string" || images.length === 0) {
            messages.push({ role: "user", content: messageText(item.content) });
          } else {
            const parts: ChatContentPart[] = [];
            for (const part of item.content) {
              switch (part.type) {
                case "text":
                  parts.push({ type: "text", text: part.text });
                  break;
                case "image":
                  parts.push({ type: "image_url", image_url: { url: toDataUrl(part) } });
                  break;
                default: {
                  const _exhaustive: never = part;
                  return _exhaustive;
                }
              }
            }
            messages.push({ role: "user", content: parts });
          }
        }
        break;
      case "tool_call":
        assistantCalls.push({
          id: item.callId,
          type: "function",
          function: { name: item.name, arguments: item.arguments },
        });
        break;
      case "tool_result":
        flushAssistant();
        messages.push({ role: "tool", tool_call_id: item.callId, content: item.output });
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }
  flushAssistant();
  return messages;
}

function toUsage(usage: ChatUsage | undefined): TokenUsage {
  if (usage === undefined) {
    return emptyTokenUsage();
  }
  return {
    inputTokens: usage.prompt_tokens,
    cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: 0,
    outputTokens: usage.completion_tokens,
  };
}

function buildResponse(
  text: string,
  refusal: string,
  toolCalls: readonly ChatToolCall[],
  finishReason: string | undefined,
  usage: TokenUsage,
): ModelResponse {
  const items: TranscriptItem[] = [];
  if (text.length > 0) {
    items.push({ type: "message", role: "assistant", content: text });
  }
  for (const call of toolCalls) {
    items.push({
      type: "tool_call",
      callId: call.id,
      name: call.function.name,
      arguments: call.function.arguments,
    });
  }
  if (refusal.length > 0 || finishReason === "content_filter") {
    return {
      type: "refusal",
      reason: refusal.length > 0 ? refusal : "content_filter",
      items,
      usage,
    };
  }
  if (finishReason === "length") {
    return { type: "incomplete", items, usage };
  }
  return { type: "completed", items, usage };
}

export async function callOpenAiChat(
  config: ResolvedModelConfig,
  request: ModelRequest,
  fetchImpl?: FetchLike,
): Promise<ModelResponse> {
  const endpoint = buildEndpoint(config.apiBase, "chat/completions");
  const response = await postModelRequest({
    endpoint,
    headers: config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` },
    body: {
      model: config.model,
      messages: toChatMessages(request.systemPrompt, request.items),
      tools: request.tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      })),
      tool_choice: "auto",
      stream: config.stream,
      ...(config.stream ? { stream_options: { include_usage: true } } : {}),
      ...(config.reasoningEffort === undefined || config.reasoningEffort === "none"
        ? {}
        : { reasoning_effort: config.reasoningEffort }),
    },
    signal: request.signal,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal);
  if (payload.kind === "json") {
    const parsed = parseProviderJson(ChatCompletionResponseSchema, payload.value, "openai-chat");
    const choice = parsed.choices[0];
    if (choice === undefined) {
      throw new ModelCallError("openai-chat returned no choices");
    }
    return buildResponse(
      choice.message.content ?? "",
      choice.message.refusal ?? "",
      choice.message.tool_calls ?? [],
      choice.finish_reason ?? undefined,
      toUsage(parsed.usage ?? undefined),
    );
  }

  let text = "";
  let refusal = "";
  let finishReason: string | undefined;
  let usage = emptyTokenUsage();
  const calls = new Map<number, { id: string; name: string; arguments: string }>();

  for await (const event of payload.events) {
    if (event.data === "[DONE]") {
      continue;
    }
    const chunk = parseSseJson(ChatStreamChunkSchema, event.data, "openai-chat");
    if (chunk.usage !== undefined && chunk.usage !== null) {
      usage = toUsage(chunk.usage);
    }
    for (const choice of chunk.choices ?? []) {
      if (choice.delta?.content) {
        text += choice.delta.content;
      }
      if (choice.delta?.refusal) {
        refusal += choice.delta.refusal;
      }
      for (const call of choice.delta?.tool_calls ?? []) {
        const existing = calls.get(call.index) ?? { id: "", name: "", arguments: "" };
        calls.set(call.index, {
          id: existing.id + (call.id ?? ""),
          name: existing.name + (call.function?.name ?? ""),
          arguments: existing.arguments + (call.function?.arguments ?? ""),
        });
      }
      if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
        finishReason = choice.finish_reason;
      }
    }
  }

  const orderedCalls: ChatToolCall[] = [...calls.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, call]) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments },
    }));
  return buildResponse(text, refusal, orderedCalls, finishReason, usage);
}
