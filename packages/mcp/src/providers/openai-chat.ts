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

const ChatStreamToolCallDeltaSchema = z.object({
  index: z.number().int().nonnegative(),
  id: z.string().nullable().optional(),
  function: z
    .object({
      name: z.string().nullable().optional(),
      arguments: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const ChatStreamChoiceSchema = z.object({
  delta: z
    .object({
      content: z.string().nullable().optional(),
      refusal: z.string().nullable().optional(),
      tool_calls: z.array(ChatStreamToolCallDeltaSchema).optional(),
    })
    .optional(),
  finish_reason: z.string().nullable().optional(),
});

const ChatStreamChunkSchema = z.object({
  choices: z.array(ChatStreamChoiceSchema).optional(),
  usage: ChatUsageSchema.nullable().optional(),
});

type ChatToolCall = z.infer<typeof ChatToolCallSchema>;
type ChatUsage = z.infer<typeof ChatUsageSchema>;
type ChatStreamToolCallDelta = z.infer<typeof ChatStreamToolCallDeltaSchema>;
type ChatStreamChoice = z.infer<typeof ChatStreamChoiceSchema>;

type ChatContentPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image_url"; readonly image_url: { readonly url: string } };

type ChatWireToolMessage = { readonly role: "tool"; readonly tool_call_id: string; readonly content: string };

type ChatWireMessage =
  | { readonly role: "system"; readonly content: string }
  | { readonly role: "user"; readonly content: string | readonly ChatContentPart[] }
  | { readonly role: "assistant"; readonly content: string | null; readonly tool_calls?: readonly ChatToolCall[] }
  | ChatWireToolMessage;

function toChatContentPart(part: ContentPart): ChatContentPart {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "image":
      return { type: "image_url", image_url: { url: toDataUrl(part) } };
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function toChatUserContent(content: string | readonly ContentPart[]): string | readonly ChatContentPart[] {
  if (typeof content === "string" || messageImages(content).length === 0) {
    return messageText(content);
  }
  return content.map(toChatContentPart);
}

interface AssistantTurnBuffer {
  readonly textParts: string[];
  readonly calls: ChatToolCall[];
  readonly results: ChatWireToolMessage[];
}

function flushAssistantTurn(messages: ChatWireMessage[], turn: AssistantTurnBuffer): void {
  const text = turn.textParts.join("\n");
  if (turn.calls.length > 0) {
    messages.push({
      role: "assistant",
      content: text.length > 0 ? text : null,
      tool_calls: [...turn.calls],
    });
  } else if (text.length > 0) {
    messages.push({ role: "assistant", content: text });
  }
  messages.push(...turn.results);
  turn.textParts.length = 0;
  turn.calls.length = 0;
  turn.results.length = 0;
}

function appendChatItem(messages: ChatWireMessage[], turn: AssistantTurnBuffer, item: TranscriptItem): void {
  switch (item.type) {
    case "message":
      if (item.role === "assistant") {
        const text = messageText(item.content);
        if (text.length > 0) {
          turn.textParts.push(text);
        }
      } else {
        flushAssistantTurn(messages, turn);
        messages.push({ role: "user", content: toChatUserContent(item.content) });
      }
      break;
    case "tool_call":
      turn.calls.push({
        id: item.callId,
        type: "function",
        function: { name: item.name, arguments: item.arguments },
      });
      break;
    case "tool_result":
      turn.results.push({ role: "tool", tool_call_id: item.callId, content: item.output });
      break;
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

export function toChatMessages(systemPrompt: string, items: readonly TranscriptItem[]): readonly ChatWireMessage[] {
  const messages: ChatWireMessage[] = [{ role: "system", content: systemPrompt }];
  const turn: AssistantTurnBuffer = { textParts: [], calls: [], results: [] };
  for (const item of items) {
    appendChatItem(messages, turn, item);
  }
  flushAssistantTurn(messages, turn);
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

interface PendingChatToolCall {
  id: string;
  name: string;
  arguments: string;
}

function firstNonEmpty(current: string, incoming: string | null | undefined): string {
  return current.length > 0 ? current : (incoming ?? "");
}

function mergeToolCallDelta(calls: Map<number, PendingChatToolCall>, delta: ChatStreamToolCallDelta): void {
  const existing = calls.get(delta.index) ?? { id: "", name: "", arguments: "" };
  calls.set(delta.index, {
    id: firstNonEmpty(existing.id, delta.id),
    name: firstNonEmpty(existing.name, delta.function?.name),
    arguments: existing.arguments + (delta.function?.arguments ?? ""),
  });
}

interface ChatStreamState {
  text: string;
  refusal: string;
  finishReason: string | undefined;
  readonly calls: Map<number, PendingChatToolCall>;
}

function applyStreamChoice(state: ChatStreamState, choice: ChatStreamChoice): void {
  if (choice.delta?.content) {
    state.text += choice.delta.content;
  }
  if (choice.delta?.refusal) {
    state.refusal += choice.delta.refusal;
  }
  for (const call of choice.delta?.tool_calls ?? []) {
    mergeToolCallDelta(state.calls, call);
  }
  if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
    state.finishReason = choice.finish_reason;
  }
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
    maxRetries: config.maxRetries,
    retryBaseMs: config.retryBaseMs,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal, config.streamIdleTimeoutMs);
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

  const state: ChatStreamState = {
    text: "",
    refusal: "",
    finishReason: undefined,
    calls: new Map<number, PendingChatToolCall>(),
  };
  let usage = emptyTokenUsage();

  for await (const event of payload.events) {
    if (event.data === "[DONE]") {
      continue;
    }
    const chunk = parseSseJson(ChatStreamChunkSchema, event.data, "openai-chat");
    if (chunk.usage !== undefined && chunk.usage !== null) {
      usage = toUsage(chunk.usage);
    }
    for (const choice of chunk.choices ?? []) {
      applyStreamChoice(state, choice);
    }
  }

  const orderedCalls: ChatToolCall[] = [...state.calls.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, call]) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments },
    }));
  return buildResponse(state.text, state.refusal, orderedCalls, state.finishReason, usage);
}
