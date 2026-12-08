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

const ResponsesUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().default(0),
  output_tokens: z.number().int().nonnegative().default(0),
  input_tokens_details: z
    .object({
      cached_tokens: z.number().int().nonnegative().optional(),
    })
    .nullable()
    .optional(),
});

const ResponsesContentPartSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  refusal: z.string().optional(),
});

const ResponsesOutputItemSchema = z.object({
  type: z.string(),
  role: z.string().optional(),
  content: z.array(ResponsesContentPartSchema).optional(),
  call_id: z.string().optional(),
  name: z.string().optional(),
  arguments: z.string().optional(),
});

const ResponsesResultSchema = z.object({
  status: z.string().optional(),
  output: z.array(ResponsesOutputItemSchema).default([]),
  usage: ResponsesUsageSchema.nullable().optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .nullable()
    .optional(),
});

const ResponsesStreamEventSchema = z.object({
  type: z.string(),
  delta: z.string().optional(),
  item: ResponsesOutputItemSchema.optional(),
  response: ResponsesResultSchema.optional(),
});

type ResponsesContentPart = z.infer<typeof ResponsesContentPartSchema>;
type ResponsesOutputItem = z.infer<typeof ResponsesOutputItemSchema>;
type ResponsesUsage = z.infer<typeof ResponsesUsageSchema>;
type ResponsesResult = z.infer<typeof ResponsesResultSchema>;
type ResponsesStreamEvent = z.infer<typeof ResponsesStreamEventSchema>;

type ResponsesInputContent =
  | { readonly type: "input_text"; readonly text: string }
  | { readonly type: "output_text"; readonly text: string }
  | { readonly type: "input_image"; readonly image_url: string };

type ResponsesInputItem =
  | { readonly type: "message"; readonly role: "user" | "assistant"; readonly content: string | readonly ResponsesInputContent[] }
  | { readonly type: "function_call"; readonly call_id: string; readonly name: string; readonly arguments: string }
  | { readonly type: "function_call_output"; readonly call_id: string; readonly output: string };

function toResponsesContentPart(part: ContentPart): ResponsesInputContent {
  switch (part.type) {
    case "text":
      return { type: "input_text", text: part.text };
    case "image":
      return { type: "input_image", image_url: toDataUrl(part) };
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function toResponsesUserContent(content: string | readonly ContentPart[]): readonly ResponsesInputContent[] {
  if (typeof content === "string" || messageImages(content).length === 0) {
    return [{ type: "input_text", text: messageText(content) }];
  }
  return content.map(toResponsesContentPart);
}

function toResponsesItem(item: TranscriptItem): ResponsesInputItem | undefined {
  switch (item.type) {
    case "message":
      if (item.role === "assistant") {
        const text = messageText(item.content);
        return text.length > 0
          ? { type: "message", role: "assistant", content: [{ type: "output_text", text }] }
          : undefined;
      }
      return { type: "message", role: "user", content: toResponsesUserContent(item.content) };
    case "tool_call":
      return {
        type: "function_call",
        call_id: item.callId,
        name: item.name,
        arguments: item.arguments,
      };
    case "tool_result":
      return {
        type: "function_call_output",
        call_id: item.callId,
        output: item.output,
      };
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

export function toResponsesInput(items: readonly TranscriptItem[]): readonly ResponsesInputItem[] {
  const input: ResponsesInputItem[] = [];
  for (const item of items) {
    const converted = toResponsesItem(item);
    if (converted !== undefined) {
      input.push(converted);
    }
  }
  return input;
}

function toUsage(usage: ResponsesUsage | null | undefined): TokenUsage {
  if (usage === undefined || usage === null) {
    return emptyTokenUsage();
  }
  return {
    inputTokens: usage.input_tokens,
    cachedInputTokens: usage.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: 0,
    outputTokens: usage.output_tokens,
  };
}

interface ParsedOutputParts {
  sawText: boolean;
  refusal: string;
}

function appendMessagePart(parts: ParsedOutputParts, items: TranscriptItem[], part: ResponsesContentPart): void {
  if (part.type === "output_text" && part.text !== undefined && part.text.length > 0) {
    parts.sawText = true;
    items.push({ type: "message", role: "assistant", content: part.text });
  } else if (part.type === "refusal" && part.refusal !== undefined) {
    parts.refusal += part.refusal;
  }
}

function appendOutputItem(parts: ParsedOutputParts, items: TranscriptItem[], output: ResponsesOutputItem): void {
  switch (output.type) {
    case "message":
      for (const part of output.content ?? []) {
        appendMessagePart(parts, items, part);
      }
      break;
    case "function_call":
      if (output.call_id !== undefined && output.name !== undefined) {
        items.push({
          type: "tool_call",
          callId: output.call_id,
          name: output.name,
          arguments: output.arguments ?? "",
        });
      }
      break;
    default:
      break;
  }
}

function toModelResponse(result: ResponsesResult, fallbackText: string): ModelResponse {
  if (result.status === "failed") {
    throw new ModelCallError(`openai-responses failed: ${result.error?.message ?? "unknown error"}`);
  }

  const items: TranscriptItem[] = [];
  const parts: ParsedOutputParts = { sawText: false, refusal: "" };
  for (const output of result.output) {
    appendOutputItem(parts, items, output);
  }
  if (!parts.sawText && fallbackText.length > 0) {
    items.unshift({ type: "message", role: "assistant", content: fallbackText });
  }

  const usage = toUsage(result.usage);
  if (parts.refusal.length > 0) {
    return { type: "refusal", reason: parts.refusal, items, usage };
  }
  if (result.status === "incomplete") {
    return { type: "incomplete", items, usage };
  }
  return { type: "completed", items, usage };
}

interface ResponsesStreamState {
  finalResponse: ResponsesResult | undefined;
  streamedText: string;
  streamedRefusal: string;
  readonly doneItems: ResponsesOutputItem[];
}

function applyStreamEvent(state: ResponsesStreamState, event: ResponsesStreamEvent): void {
  switch (event.type) {
    case "response.output_text.delta":
      state.streamedText += event.delta ?? "";
      break;
    case "response.refusal.delta":
      state.streamedRefusal += event.delta ?? "";
      break;
    case "response.output_item.done":
      if (event.item !== undefined) {
        state.doneItems.push(event.item);
      }
      break;
    case "response.completed":
    case "response.incomplete":
    case "response.failed":
      if (event.response !== undefined) {
        state.finalResponse = event.response;
      }
      break;
    default:
      break;
  }
}

export async function callOpenAiResponses(
  config: ResolvedModelConfig,
  request: ModelRequest,
  fetchImpl?: FetchLike,
): Promise<ModelResponse> {
  const endpoint = buildEndpoint(config.apiBase, "responses");
  const response = await postModelRequest({
    endpoint,
    headers: config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` },
    body: {
      model: config.model,
      instructions: request.systemPrompt,
      input: toResponsesInput(request.items),
      tools: request.tools.map((tool) => ({
        type: "function",
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
        strict: false,
      })),
      tool_choice: "auto",
      store: false,
      stream: config.stream,
      ...(config.reasoningEffort === undefined || config.reasoningEffort === "none"
        ? {}
        : { reasoning: { effort: config.reasoningEffort } }),
    },
    signal: request.signal,
    maxRetries: config.maxRetries,
    retryBaseMs: config.retryBaseMs,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal, config.streamIdleTimeoutMs);
  if (payload.kind === "json") {
    const parsed = parseProviderJson(ResponsesResultSchema, payload.value, "openai-responses");
    return toModelResponse(parsed, "");
  }

  const state: ResponsesStreamState = {
    finalResponse: undefined,
    streamedText: "",
    streamedRefusal: "",
    doneItems: [],
  };

  for await (const event of payload.events) {
    if (event.data === "[DONE]") {
      continue;
    }
    applyStreamEvent(state, parseSseJson(ResponsesStreamEventSchema, event.data, "openai-responses"));
  }

  const fallbackText = state.streamedText + state.streamedRefusal;
  if (state.finalResponse !== undefined) {
    if (state.streamedRefusal.length > 0 && state.finalResponse.status === "completed") {
      return {
        type: "refusal",
        reason: state.streamedRefusal,
        items: [{ type: "message", role: "assistant", content: state.streamedRefusal }],
        usage: toUsage(state.finalResponse.usage),
      };
    }
    return toModelResponse(state.finalResponse, fallbackText);
  }
  return toModelResponse({ status: "completed", output: state.doneItems }, fallbackText);
}
