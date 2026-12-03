import { ModelCallError } from "@subzero/core";
import type {
  ContentPart,
  ModelRequest,
  ModelResponse,
  ModelRoute,
  TokenUsage,
  TranscriptItem,
} from "@subzero/core";
import { z } from "zod";
import type { ProviderKind, ResolvedModelConfig } from "./config.js";

const MAX_ERROR_BODY_CHARS = 8_000;

const OpenAiUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().default(0),
  output_tokens: z.number().int().nonnegative().default(0),
  input_tokens_details: z
    .object({
      cached_tokens: z.number().int().nonnegative().default(0),
    })
    .optional(),
});

const OpenAiEnvelopeSchema = z.object({
  status: z.string().optional(),
  error: z
    .object({
      message: z.string().optional(),
      code: z.union([z.string(), z.number()]).optional(),
    })
    .nullish(),
  output: z.array(z.record(z.string(), z.unknown())).default([]),
  usage: OpenAiUsageSchema.optional(),
});

const OpenAiFunctionCallSchema = z.object({
  call_id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.string(),
});

const OpenAiMessageSchema = z.object({
  role: z.string().default("assistant"),
  content: z.array(z.record(z.string(), z.unknown())).default([]),
});

const AnthropicUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().default(0),
  output_tokens: z.number().int().nonnegative().default(0),
  cache_creation_input_tokens: z.number().int().nonnegative().nullish(),
  cache_read_input_tokens: z.number().int().nonnegative().nullish(),
});

const AnthropicEnvelopeSchema = z.object({
  stop_reason: z.string().nullish(),
  content: z.array(z.record(z.string(), z.unknown())).default([]),
  usage: AnthropicUsageSchema.optional(),
});

const AnthropicToolUseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.record(z.string(), z.unknown()).default({}),
});

function dataUrl(part: Extract<ContentPart, { type: "image" }>): string {
  return `data:${part.mimeType};base64,${part.dataBase64}`;
}

function openAiUserContent(content: string | readonly ContentPart[]): unknown[] {
  if (typeof content === "string") {
    return [{ type: "input_text", text: content }];
  }
  return content.map((part) =>
    part.type === "text"
      ? { type: "input_text", text: part.text }
      : { type: "input_image", image_url: dataUrl(part) },
  );
}

function openAiAssistantContent(content: string | readonly ContentPart[]): unknown[] {
  if (typeof content === "string") {
    return [{ type: "output_text", text: content }];
  }
  return content
    .filter((part) => part.type === "text")
    .map((part) => ({ type: "output_text", text: part.text }));
}

export function toOpenAiInput(items: readonly TranscriptItem[]): unknown[] {
  const input: unknown[] = [];
  for (const item of items) {
    switch (item.type) {
      case "message":
        input.push({
          type: "message",
          role: item.role,
          content:
            item.role === "user" ? openAiUserContent(item.content) : openAiAssistantContent(item.content),
        });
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

function openAiReasoning(effort: ModelRoute["reasoningEffort"]): { effort: string } | undefined {
  switch (effort) {
    case undefined:
    case "none":
      return undefined;
    case "low":
    case "medium":
    case "high":
    case "xhigh":
      return { effort };
    case "max":
      return { effort: "xhigh" };
    default: {
      const _exhaustive: never = effort;
      return _exhaustive;
    }
  }
}

export function buildOpenAiRequestBody(config: ResolvedModelConfig, request: ModelRequest): Record<string, unknown> {
  const reasoning = openAiReasoning(config.route.reasoningEffort);
  return {
    model: config.route.model,
    instructions: request.systemPrompt,
    input: toOpenAiInput(request.items),
    tools: request.tools.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: false,
    })),
    tool_choice: "auto",
    parallel_tool_calls: true,
    store: false,
    stream: false,
    ...(reasoning === undefined ? {} : { reasoning }),
  };
}

function parseOpenAiOutput(output: readonly Record<string, unknown>[]): {
  items: TranscriptItem[];
  refusal?: string;
} {
  const items: TranscriptItem[] = [];
  const textParts: string[] = [];
  const refusals: string[] = [];

  for (const rawItem of output) {
    const type = rawItem.type;
    if (type === "function_call") {
      const call = OpenAiFunctionCallSchema.parse(rawItem);
      items.push({ type: "tool_call", callId: call.call_id, name: call.name, arguments: call.arguments });
    } else if (type === "message") {
      const message = OpenAiMessageSchema.parse(rawItem);
      for (const part of message.content) {
        if (part.type === "output_text" || part.type === "text") {
          const text = z.string().safeParse(part.text);
          if (text.success) {
            textParts.push(text.data);
          }
        } else if (part.type === "refusal") {
          const reason = z.string().safeParse(part.refusal);
          if (reason.success) {
            refusals.push(reason.data);
          }
        }
      }
    }
  }

  if (textParts.length > 0) {
    items.unshift({ type: "message", role: "assistant", content: textParts.join("\n") });
  }
  return { items, ...(refusals.length > 0 ? { refusal: refusals.join("\n") } : {}) };
}

export function parseOpenAiResponse(raw: unknown): ModelResponse {
  const envelope = OpenAiEnvelopeSchema.parse(raw);
  if (envelope.error !== undefined && envelope.error !== null) {
    throw new ModelCallError(`OpenAI Responses error: ${envelope.error.message ?? String(envelope.error.code ?? "unknown")}`);
  }
  const usage = envelope.usage ?? { input_tokens: 0, output_tokens: 0 };
  const parsed = parseOpenAiOutput(envelope.output);
  const tokenUsage: TokenUsage = {
    inputTokens: usage.input_tokens,
    cachedInputTokens: usage.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: 0,
    outputTokens: usage.output_tokens,
  };
  if (parsed.refusal !== undefined) {
    return { type: "refusal", reason: parsed.refusal, items: parsed.items, usage: tokenUsage };
  }
  if (envelope.status === "failed" || envelope.status === "cancelled") {
    throw new ModelCallError(`OpenAI Responses status: ${envelope.status}`);
  }
  return {
    type: envelope.status === "incomplete" ? "incomplete" : "completed",
    items: parsed.items,
    usage: tokenUsage,
  };
}

type AnthropicBlock =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly source: { readonly type: "base64"; readonly media_type: string; readonly data: string } }
  | { readonly type: "tool_use"; readonly id: string; readonly name: string; readonly input: Record<string, unknown> }
  | { readonly type: "tool_result"; readonly tool_use_id: string; readonly content: string };

interface AnthropicMessage {
  readonly role: "user" | "assistant";
  readonly content: AnthropicBlock[];
}

function anthropicUserBlocks(content: string | readonly ContentPart[]): AnthropicBlock[] {
  if (typeof content === "string") {
    return [{ type: "text", text: content }];
  }
  return content.map((part) =>
    part.type === "text"
      ? { type: "text", text: part.text }
      : {
          type: "image",
          source: { type: "base64", media_type: part.mimeType, data: part.dataBase64 },
        },
  );
}

function parseToolInput(rawArguments: string): Record<string, unknown> {
  try {
    const decoded: unknown = JSON.parse(rawArguments);
    const record = z.record(z.string(), z.unknown()).safeParse(decoded);
    return record.success ? record.data : {};
  } catch {
    return {};
  }
}

export function toAnthropicMessages(items: readonly TranscriptItem[]): AnthropicMessage[] {
  const messages: AnthropicMessage[] = [];
  const pushBlock = (role: "user" | "assistant", block: AnthropicBlock): void => {
    const last = messages.at(-1);
    if (last !== undefined && last.role === role) {
      last.content.push(block);
    } else {
      messages.push({ role, content: [block] });
    }
  };

  for (const item of items) {
    switch (item.type) {
      case "message":
        if (item.role === "user") {
          for (const block of anthropicUserBlocks(item.content)) {
            pushBlock("user", block);
          }
        } else if (typeof item.content === "string") {
          pushBlock("assistant", { type: "text", text: item.content });
        } else {
          for (const part of item.content) {
            if (part.type === "text") {
              pushBlock("assistant", { type: "text", text: part.text });
            }
          }
        }
        break;
      case "tool_call":
        pushBlock("assistant", {
          type: "tool_use",
          id: item.callId,
          name: item.name,
          input: parseToolInput(item.arguments),
        });
        break;
      case "tool_result":
        pushBlock("user", { type: "tool_result", tool_use_id: item.callId, content: item.output });
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }
  return messages;
}

function anthropicThinkingBudget(effort: ModelRoute["reasoningEffort"]): number | undefined {
  switch (effort) {
    case undefined:
    case "none":
      return undefined;
    case "low":
      return 2_048;
    case "medium":
      return 8_192;
    case "high":
    case "xhigh":
    case "max":
      return 16_384;
    default: {
      const _exhaustive: never = effort;
      return _exhaustive;
    }
  }
}

export function buildAnthropicRequestBody(config: ResolvedModelConfig, request: ModelRequest): Record<string, unknown> {
  const budget = anthropicThinkingBudget(config.route.reasoningEffort);
  return {
    model: config.route.model,
    max_tokens: budget === undefined ? 16_384 : budget + 8_192,
    system: request.systemPrompt,
    messages: toAnthropicMessages(request.items),
    tools: request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    })),
    ...(budget === undefined ? {} : { thinking: { type: "enabled", budget_tokens: budget } }),
  };
}

export function parseAnthropicResponse(raw: unknown): ModelResponse {
  const envelope = AnthropicEnvelopeSchema.parse(raw);
  const usage = envelope.usage ?? { input_tokens: 0, output_tokens: 0 };
  const tokenUsage: TokenUsage = {
    inputTokens: usage.input_tokens,
    cachedInputTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    outputTokens: usage.output_tokens,
  };
  const items: TranscriptItem[] = [];
  const textParts: string[] = [];
  const refusals: string[] = [];

  for (const block of envelope.content) {
    const type = block.type;
    if (type === "text") {
      const text = z.string().safeParse(block.text);
      if (text.success) {
        textParts.push(text.data);
      }
    } else if (type === "tool_use") {
      const call = AnthropicToolUseSchema.parse(block);
      items.push({
        type: "tool_call",
        callId: call.id,
        name: call.name,
        arguments: JSON.stringify(call.input),
      });
    } else if (type === "refusal") {
      const reason = z.string().safeParse(block.refusal ?? block.text);
      if (reason.success) {
        refusals.push(reason.data);
      }
    }
  }

  if (textParts.length > 0) {
    items.unshift({ type: "message", role: "assistant", content: textParts.join("\n") });
  }
  if (envelope.stop_reason === "refusal" || refusals.length > 0) {
    return {
      type: "refusal",
      reason: refusals.join("\n") || "refused by model",
      items,
      usage: tokenUsage,
    };
  }
  return {
    type: envelope.stop_reason === "max_tokens" ? "incomplete" : "completed",
    items,
    usage: tokenUsage,
  };
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, MAX_ERROR_BODY_CHARS);
  } catch {
    return "";
  }
}

async function postJson(options: {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
  readonly signal: AbortSignal;
  readonly kind: ProviderKind;
}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(options.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...options.headers },
      body: JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal.aborted) {
      throw new ModelCallError(`${options.kind} request aborted`, { cause: error });
    }
    throw new ModelCallError(`${options.kind} network error: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }

  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ModelCallError(`${options.kind} API returned HTTP ${response.status}`, {
      status: response.status,
      body,
    });
  }

  let decoded: unknown;
  try {
    decoded = await response.json();
  } catch (error) {
    throw new ModelCallError(`${options.kind} API returned invalid JSON`, { cause: error });
  }
  const parsed = z.unknown().safeParse(decoded);
  if (!parsed.success) {
    throw new ModelCallError(`${options.kind} API returned an empty response`);
  }
  return parsed.data;
}

export function createModelCaller(config: ResolvedModelConfig): (request: ModelRequest) => Promise<ModelResponse> {
  return async (request) => {
    if (config.apiKey === undefined && config.requiresApiKey) {
      throw new ModelCallError(
        `Missing API key for ${config.kind} (checked ${config.checkedEnvVars.join(", ")}). Codex forwards only .mcp.json env_vars to MCP servers; set SUBZERO_API_KEY or add the [model_providers] env_key variable to env_vars.`,
      );
    }
    if (config.kind === "anthropic") {
      const base = config.baseUrl.endsWith("/v1") ? config.baseUrl : `${config.baseUrl}/v1`;
      const raw = await postJson({
        url: `${base}/messages`,
        headers: {
          ...(config.apiKey === undefined ? {} : { "x-api-key": config.apiKey }),
          "anthropic-version": "2023-06-01",
        },
        body: buildAnthropicRequestBody(config, request),
        signal: request.signal,
        kind: "anthropic",
      });
      return parseAnthropicResponse(raw);
    }
    const raw = await postJson({
      url: `${config.baseUrl}/responses`,
      headers: config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` },
      body: buildOpenAiRequestBody(config, request),
      signal: request.signal,
      kind: "openai",
    });
    return parseOpenAiResponse(raw);
  };
}
