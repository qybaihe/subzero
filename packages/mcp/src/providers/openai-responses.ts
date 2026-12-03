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

type ResponsesOutputItem = z.infer<typeof ResponsesOutputItemSchema>;
type ResponsesUsage = z.infer<typeof ResponsesUsageSchema>;
type ResponsesResult = z.infer<typeof ResponsesResultSchema>;

type ResponsesInputContent =
  | { readonly type: "input_text"; readonly text: string }
  | { readonly type: "output_text"; readonly text: string }
  | { readonly type: "input_image"; readonly image_url: string };

type ResponsesInputItem =
  | { readonly type: "message"; readonly role: "user" | "assistant"; readonly content: string | readonly ResponsesInputContent[] }
  | { readonly type: "function_call"; readonly call_id: string; readonly name: string; readonly arguments: string }
  | { readonly type: "function_call_output"; readonly call_id: string; readonly output: string };

export function toResponsesInput(items: readonly TranscriptItem[]): readonly ResponsesInputItem[] {
  const input: ResponsesInputItem[] = [];
  for (const item of items) {
    switch (item.type) {
      case "message":
        if (item.role === "assistant") {
          const text = messageText(item.content);
          if (text.length > 0) {
            input.push({
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text }],
            });
          }
        } else if (typeof item.content === "string" || messageImages(item.content).length === 0) {
          input.push({
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: messageText(item.content) }],
          });
        } else {
          const content: ResponsesInputContent[] = [];
          for (const part of item.content) {
            switch (part.type) {
              case "text":
                content.push({ type: "input_text", text: part.text });
                break;
              case "image":
                content.push({ type: "input_image", image_url: toDataUrl(part) });
                break;
              default: {
                const _exhaustive: never = part;
                return _exhaustive;
              }
            }
          }
          input.push({ type: "message", role: "user", content });
        }
        break;
      case "tool_call":
        input.push({
          type: "function_call",
          call_id: item.callId,
          name: item.name,
          arguments: item.arguments,
        });
        break;
      case "tool_result":
        input.push({
          type: "function_call_output",
          call_id: item.callId,
          output: item.output,
        });
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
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

function toModelResponse(result: ResponsesResult, fallbackText: string): ModelResponse {
  if (result.status === "failed") {
    throw new ModelCallError(`openai-responses failed: ${result.error?.message ?? "unknown error"}`);
  }

  const items: TranscriptItem[] = [];
  let refusal = "";
  let sawText = false;
  for (const output of result.output) {
    switch (output.type) {
      case "message":
        for (const part of output.content ?? []) {
          if (part.type === "output_text" && part.text !== undefined && part.text.length > 0) {
            sawText = true;
            items.push({ type: "message", role: "assistant", content: part.text });
          } else if (part.type === "refusal" && part.refusal !== undefined) {
            refusal += part.refusal;
          }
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
  if (!sawText && fallbackText.length > 0) {
    items.unshift({ type: "message", role: "assistant", content: fallbackText });
  }

  const usage = toUsage(result.usage);
  if (refusal.length > 0) {
    return { type: "refusal", reason: refusal, items, usage };
  }
  if (result.status === "incomplete") {
    return { type: "incomplete", items, usage };
  }
  return { type: "completed", items, usage };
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
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });

  const payload = await readModelPayload(response, request.signal);
  if (payload.kind === "json") {
    const parsed = parseProviderJson(ResponsesResultSchema, payload.value, "openai-responses");
    return toModelResponse(parsed, "");
  }

  let finalResponse: ResponsesResult | undefined;
  let streamedText = "";
  let streamedRefusal = "";
  const doneItems: ResponsesOutputItem[] = [];

  for await (const event of payload.events) {
    if (event.data === "[DONE]") {
      continue;
    }
    const parsed = parseSseJson(ResponsesStreamEventSchema, event.data, "openai-responses");
    switch (parsed.type) {
      case "response.output_text.delta":
        streamedText += parsed.delta ?? "";
        break;
      case "response.refusal.delta":
        streamedRefusal += parsed.delta ?? "";
        break;
      case "response.output_item.done":
        if (parsed.item !== undefined) {
          doneItems.push(parsed.item);
        }
        break;
      case "response.completed":
      case "response.incomplete":
      case "response.failed":
        if (parsed.response !== undefined) {
          finalResponse = parsed.response;
        }
        break;
      default:
        break;
    }
  }

  const fallbackText = streamedText + streamedRefusal;
  if (finalResponse !== undefined) {
    if (streamedRefusal.length > 0 && finalResponse.status === "completed") {
      return {
        type: "refusal",
        reason: streamedRefusal,
        items: [{ type: "message", role: "assistant", content: streamedRefusal }],
        usage: toUsage(finalResponse.usage),
      };
    }
    return toModelResponse(finalResponse, fallbackText);
  }
  return toModelResponse({ status: "completed", output: doneItems }, fallbackText);
}
