import { z } from "zod";

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export const ImageMimeTypeSchema = z.enum(IMAGE_MIME_TYPES);

export const TextContentPartSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

export const ImageContentPartSchema = z.object({
  type: z.literal("image"),
  mimeType: ImageMimeTypeSchema,
  dataBase64: z.string().min(1),
});

export const ContentPartSchema = z.discriminatedUnion("type", [
  TextContentPartSchema,
  ImageContentPartSchema,
]);

export const MessageContentSchema = z.union([
  z.string(),
  z.array(ContentPartSchema),
]);

export const TranscriptItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message"),
    role: z.enum(["user", "assistant"]),
    content: MessageContentSchema,
  }),
  z.object({
    type: z.literal("tool_call"),
    callId: z.string().min(1),
    name: z.string().min(1),
    arguments: z.string(),
  }),
  z.object({
    type: z.literal("tool_result"),
    callId: z.string().min(1),
    output: z.string(),
  }),
]);

export const TranscriptFileSchema = z.union([
  z.object({ items: z.array(TranscriptItemSchema) }),
  z.array(TranscriptItemSchema),
]);

export const BashToolParametersSchema = z.object({
  command: z.string().min(1),
  timeout_s: z.number().int().min(1).max(86400).optional(),
  description: z.string().min(1),
});

export type TextContentPart = z.infer<typeof TextContentPartSchema>;
export type ImageContentPart = z.infer<typeof ImageContentPartSchema>;
export type ContentPart = z.infer<typeof ContentPartSchema>;
export type MessageContent = z.infer<typeof MessageContentSchema>;
export type TranscriptItem = z.infer<typeof TranscriptItemSchema>;
export type ImageMimeType = z.infer<typeof ImageMimeTypeSchema>;

export class TranscriptParseError extends Error {
  constructor(message: string, options: { cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "TranscriptParseError";
  }
}

export function parseTranscriptJson(raw: string): TranscriptItem[] {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch (error) {
    throw new TranscriptParseError("transcript is not valid JSON", { cause: error });
  }
  const parsed = TranscriptFileSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new TranscriptParseError(`transcript schema mismatch: ${parsed.error.issues[0]?.message ?? "invalid shape"}`);
  }
  return Array.isArray(parsed.data) ? parsed.data : parsed.data.items;
}

export function parseBashToolParameters(raw: string): z.infer<typeof BashToolParametersSchema> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch (error) {
    throw new TranscriptParseError("bash arguments are not valid JSON", { cause: error });
  }
  return BashToolParametersSchema.parse(decoded);
}
