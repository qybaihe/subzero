import { ModelCallError } from "@subzero/core";
import type { ContentPart, ImageContentPart, TokenUsage, TranscriptItem } from "@subzero/core";
import { z } from "zod";

export function toDataUrl(part: ImageContentPart): string {
  return `data:${part.mimeType};base64,${part.dataBase64}`;
}

export function messageText(content: string | readonly ContentPart[]): string {
  if (typeof content === "string") {
    return content;
  }
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export function messageImages(content: string | readonly ContentPart[]): readonly ImageContentPart[] {
  if (typeof content === "string") {
    return [];
  }
  return content.filter((part) => part.type === "image");
}

export function parseToolInput(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function parseProviderJson<S extends z.ZodType>(schema: S, value: unknown, provider: string): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".") ?? "response";
    throw new ModelCallError(`Invalid ${provider} response at ${path}: ${issue?.message ?? "schema mismatch"}`);
  }
  return parsed.data;
}

export function parseSseJson<S extends z.ZodType>(schema: S, data: string, provider: string): z.output<S> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(data);
  } catch (error) {
    throw new ModelCallError(`Invalid JSON in ${provider} SSE event`, { cause: error });
  }
  return parseProviderJson(schema, decoded, provider);
}

export function emptyTokenUsage(): TokenUsage {
  return { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };
}
