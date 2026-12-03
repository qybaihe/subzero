import {
  ModelCallError,
  type BashToolSchema,
  type ContentPart,
  type ModelResponse,
  type TokenUsage,
  type TranscriptItem,
} from "@subzero/core";
import type {
  Api,
  AssistantMessage,
  ImageContent,
  JsonObject,
  JsonValue,
  Message,
  Model,
  TextContent,
  Tool,
  ToolCall,
  Usage,
} from "@earendil-works/pi-ai";

const HTTP_STATUS_PATTERN = /^(?:[A-Za-z][A-Za-z0-9 _-]*\s*\((\d{3})\)|(\d{3})\b)/;

const ZERO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export function extractHttpStatus(errorMessage: string): number | undefined {
  const match = HTTP_STATUS_PATTERN.exec(errorMessage.trim());
  const raw = match?.[1] ?? match?.[2];
  return raw === undefined ? undefined : Number(raw);
}

export function toTokenUsage(usage: Usage): TokenUsage {
  return {
    inputTokens: usage.input + usage.cacheRead + usage.cacheWrite,
    cachedInputTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite,
    outputTokens: usage.output,
    costUsd: usage.cost.total,
  };
}

export function toPiTool(schema: BashToolSchema): Tool {
  return {
    name: schema.name,
    description: schema.description,
    parameters: schema.parameters,
  };
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value === "object") {
    return Object.values(value).every(isJsonValue);
  }
  return false;
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolArguments(raw: string): { ok: true; value: JsonObject } | { ok: false; error: string } {
  try {
    const decoded: unknown = JSON.parse(raw);
    if (isJsonValue(decoded) && isJsonObject(decoded)) {
      return { ok: true, value: decoded };
    }
    return { ok: false, error: "tool_call arguments must be a JSON object" };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function toPiTextPart(part: ContentPart): TextContent | ImageContent {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "image":
      return { type: "image", data: part.dataBase64, mimeType: part.mimeType };
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function toPiAssistantContent(parts: readonly ContentPart[]): TextContent[] {
  const content: TextContent[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      content.push({ type: "text", text: part.text });
    }
  }
  return content;
}

type PendingAssistant = Extract<Message, { role: "assistant" }>;

function createPendingAssistant(model: Model<Api>, now: () => number): PendingAssistant {
  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: ZERO_USAGE,
    stopReason: "stop",
    timestamp: now(),
  };
}

function flushAssistant(pending: PendingAssistant | undefined, out: Message[]): void {
  if (pending === undefined || pending.content.length === 0) {
    return;
  }
  const hasToolCall = pending.content.some((part) => part.type === "toolCall");
  out.push({ ...pending, stopReason: hasToolCall ? "toolUse" : "stop" });
}

function assistantTextParts(content: Extract<TranscriptItem, { type: "message" }>["content"]): TextContent[] {
  if (typeof content === "string") {
    return content.length > 0 ? [{ type: "text", text: content }] : [];
  }
  return toPiAssistantContent(content);
}

function prependAssistantText(pending: PendingAssistant, parts: readonly TextContent[]): void {
  if (parts.length === 0) {
    return;
  }
  const firstToolCall = pending.content.findIndex((part) => part.type === "toolCall");
  if (firstToolCall < 0) {
    pending.content.push(...parts);
  } else {
    pending.content.splice(firstToolCall, 0, ...parts);
  }
}

export function toPiMessages(
  items: readonly TranscriptItem[],
  model: Model<Api>,
  now: () => number = Date.now,
): Message[] {
  const out: Message[] = [];
  let pending: PendingAssistant | undefined;
  let awaitingResults = false;

  for (const item of items) {
    switch (item.type) {
      case "message": {
        if (item.role === "user") {
          flushAssistant(pending, out);
          pending = undefined;
          awaitingResults = false;
          out.push({
            role: "user",
            content: typeof item.content === "string" ? item.content : item.content.map(toPiTextPart),
            timestamp: now(),
          });
        } else if (pending !== undefined && awaitingResults) {
          prependAssistantText(pending, assistantTextParts(item.content));
        } else {
          flushAssistant(pending, out);
          pending = createPendingAssistant(model, now);
          pending.content.push(...assistantTextParts(item.content));
        }
        break;
      }
      case "tool_call": {
        pending ??= createPendingAssistant(model, now);
        awaitingResults = true;
        const parsed = parseToolArguments(item.arguments);
        pending.content.push({
          type: "toolCall",
          id: item.callId,
          name: item.name,
          arguments: parsed.ok ? parsed.value : {},
          ...(parsed.ok ? {} : { argumentsError: parsed.error }),
        });
        break;
      }
      case "tool_result": {
        flushAssistant(pending, out);
        pending = undefined;
        awaitingResults = false;
        out.push({
          role: "toolResult",
          toolCallId: item.callId,
          toolName: "bash",
          content: [{ type: "text", text: item.output }],
          isError: false,
          timestamp: now(),
        });
        break;
      }
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }

  flushAssistant(pending, out);
  return out;
}

function fromAssistantContent(content: AssistantMessage["content"]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const text = content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
  if (text.length > 0) {
    items.push({ type: "message", role: "assistant", content: text });
  }
  for (const part of content) {
    if (part.type === "toolCall") {
      items.push({
        type: "tool_call",
        callId: part.id,
        name: part.name,
        arguments: part.argumentsError === undefined ? JSON.stringify(part.arguments) : JSON.stringify({}),
      });
    }
  }
  return items;
}

export function toModelResponse(message: AssistantMessage): ModelResponse {
  switch (message.stopReason) {
    case "stop":
    case "toolUse":
      return {
        type: "completed",
        items: fromAssistantContent(message.content),
        usage: toTokenUsage(message.usage),
      };
    case "length":
      return {
        type: "incomplete",
        items: fromAssistantContent(message.content),
        usage: toTokenUsage(message.usage),
      };
    case "error": {
      const reason = message.errorMessage ?? "Pi model request failed";
      const status = extractHttpStatus(reason);
      throw new ModelCallError(reason, status === undefined ? {} : { status });
    }
    case "aborted":
      throw new ModelCallError(message.errorMessage ?? "Pi model request aborted");
    case "pending":
    case "deferred":
      throw new ModelCallError(`Unexpected non-final stop reason "${message.stopReason}" from Pi stream`);
    default: {
      const _exhaustive: never = message.stopReason;
      return _exhaustive;
    }
  }
}
