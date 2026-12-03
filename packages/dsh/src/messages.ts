import { randomUUID } from "node:crypto";
import type { AttachmentStore, ImageAttachmentRef } from "@deepseek-ai/dsh-attachment";
import type { ContentBlock, Message, RequestMessage, ToolCallBlock } from "@deepseek-ai/dsh-llm";
import { ModelCallError } from "@subzero/core";
import type { ContentPart, ImageMimeType, ModelRoute, TranscriptItem } from "@subzero/core";
import { z } from "zod";
import { parseMessageId, parseToolCallId } from "./ids.js";

export interface EncodedImage {
  readonly mimeType: ImageMimeType;
  readonly dataBase64: string;
}

export type ImageAdmitter = (image: EncodedImage) => Promise<ImageAttachmentRef>;

const ErrorFactsSchema = z.object({
  message: z.string().optional(),
  code: z.string().optional(),
  status: z.number().int().optional(),
  failure: z
    .object({
      code: z.string().optional(),
      status: z.number().int().optional(),
    })
    .optional(),
});

const ImageAdmissionErrorSchema = z.object({
  code: z.enum([
    "TOO_MANY_IMAGES",
    "IMAGES_TOO_LARGE",
    "UNSUPPORTED_IMAGE_TYPE",
    "INVALID_IMAGE_BASE64",
    "INVALID_IMAGE",
    "IMAGE_TYPE_MISMATCH",
    "IMAGE_TOO_LARGE",
    "IMAGE_TOO_MANY_PIXELS",
    "IMAGE_DIMENSION_TOO_LARGE",
  ]),
});

export function toModelCallError(error: unknown, fallbackMessage: string): ModelCallError {
  if (error instanceof ModelCallError) {
    return error;
  }
  const facts = ErrorFactsSchema.safeParse(error);
  const message =
    facts.success && facts.data.message !== undefined && facts.data.message.length > 0
      ? facts.data.message
      : error instanceof Error && error.message.length > 0
        ? error.message
        : fallbackMessage;
  const admission = ImageAdmissionErrorSchema.safeParse(error);
  const status = admission.success ? 400 : facts.success ? (facts.data.failure?.status ?? facts.data.status) : undefined;
  const code = facts.success ? (facts.data.failure?.code ?? facts.data.code) : undefined;
  return new ModelCallError(message, {
    ...(status === undefined ? {} : { status }),
    ...(code === undefined ? {} : { code }),
    cause: error,
  });
}

export function createImageAdmitter(attachments: AttachmentStore | undefined): ImageAdmitter {
  const cache = new Map<string, Promise<ImageAttachmentRef>>();
  return (image: EncodedImage): Promise<ImageAttachmentRef> => {
    if (attachments === undefined) {
      return Promise.reject(
        new ModelCallError("subzero: image transcript parts require the DSH attachment service", {
          code: "UNSUPPORTED_CONTENT",
        }),
      );
    }
    const key = `${image.mimeType}:${image.dataBase64}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const bytes = new Uint8Array(Buffer.from(image.dataBase64, "base64"));
    const pending = attachments
      .saveImage({ data: bytes, mediaType: image.mimeType })
      .catch((error: unknown) => {
        cache.delete(key);
        throw toModelCallError(error, "subzero: failed to admit transcript image");
      });
    cache.set(key, pending);
    return pending;
  };
}

async function contentToBlocks(
  content: string | readonly ContentPart[],
  admitImage: ImageAdmitter,
): Promise<ContentBlock[]> {
  if (typeof content === "string") {
    return content.length === 0 ? [] : [{ type: "text", text: content }];
  }
  const blocks: ContentBlock[] = [];
  for (const part of content) {
    switch (part.type) {
      case "text":
        if (part.text.length > 0) {
          blocks.push({ type: "text", text: part.text });
        }
        break;
      case "image":
        blocks.push({ type: "image", attachment: await admitImage(part) });
        break;
      default: {
        const _exhaustive: never = part;
        return _exhaustive;
      }
    }
  }
  return blocks;
}

function toToolCallBlock(item: Extract<TranscriptItem, { type: "tool_call" }>): ToolCallBlock {
  return {
    type: "tool-call",
    id: parseToolCallId(item.callId),
    name: item.name,
    arguments: item.arguments,
  };
}

export async function transcriptToMessages(
  items: readonly TranscriptItem[],
  route: ModelRoute,
  admitImage: ImageAdmitter,
): Promise<RequestMessage[]> {
  const messages: Message[] = [];
  let index = 0;
  while (index < items.length) {
    const item = items[index];
    if (item === undefined) {
      break;
    }
    switch (item.type) {
      case "message": {
        const content = await contentToBlocks(item.content, admitImage);
        if (item.role === "user") {
          messages.push({
            id: parseMessageId(randomUUID()),
            role: "user",
            content,
            source: { kind: "user" },
          });
          index += 1;
          break;
        }
        const toolCalls: ToolCallBlock[] = [];
        let next = index + 1;
        while (next < items.length) {
          const candidate = items[next];
          if (candidate === undefined || candidate.type !== "tool_call") {
            break;
          }
          toolCalls.push(toToolCallBlock(candidate));
          next += 1;
        }
        messages.push({
          id: parseMessageId(randomUUID()),
          role: "assistant",
          content: [...content, ...toolCalls],
          source: { kind: "model", provider: route.provider, model: route.model },
        });
        index = next;
        break;
      }
      case "tool_call": {
        const toolCalls: ToolCallBlock[] = [];
        let next = index;
        while (next < items.length) {
          const candidate = items[next];
          if (candidate === undefined || candidate.type !== "tool_call") {
            break;
          }
          toolCalls.push(toToolCallBlock(candidate));
          next += 1;
        }
        messages.push({
          id: parseMessageId(randomUUID()),
          role: "assistant",
          content: toolCalls,
          source: { kind: "model", provider: route.provider, model: route.model },
        });
        index = next;
        break;
      }
      case "tool_result": {
        const callId = parseToolCallId(item.callId);
        messages.push({
          id: parseMessageId(randomUUID()),
          role: "tool",
          content: item.output.length === 0 ? [] : [{ type: "text", text: item.output }],
          source: { kind: "tool", callId },
          toolCallId: callId,
        });
        index += 1;
        break;
      }
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }
  return messages;
}

export function promptToTask(prompt: readonly ContentBlock[], attachments: AttachmentStore | undefined): string {
  const parts: string[] = [];
  for (const block of prompt) {
    switch (block.type) {
      case "text":
        if (block.text.trim().length > 0) {
          parts.push(block.text);
        }
        break;
      case "image": {
        const hostPath = attachments?.imageHostPath(block.attachment);
        const label = hostPath ?? block.attachment.name ?? String(block.attachment.attachmentId);
        parts.push(`[image attachment: ${label}]`);
        break;
      }
      case "file":
        parts.push(`[file attachment: ${block.attachment.name}]`);
        break;
      default:
        break;
    }
  }
  return parts.join("\n\n");
}
