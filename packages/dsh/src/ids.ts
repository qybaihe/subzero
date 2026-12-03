import type { MessageId, ReasoningEffortId, ToolCallId } from "@deepseek-ai/dsh-llm";
import type { SessionId } from "@deepseek-ai/dsh-session";

function isNonEmptyId(value: string): boolean {
  return value.trim().length > 0;
}

export function isSessionId(value: string): value is SessionId {
  return isNonEmptyId(value);
}

export function parseSessionId(value: string): SessionId {
  if (!isSessionId(value)) {
    throw new Error("session id must be a non-empty string");
  }
  return value;
}

export function isMessageId(value: string): value is MessageId {
  return isNonEmptyId(value);
}

export function parseMessageId(value: string): MessageId {
  if (!isMessageId(value)) {
    throw new Error("message id must be a non-empty string");
  }
  return value;
}

export function isToolCallId(value: string): value is ToolCallId {
  return isNonEmptyId(value);
}

export function parseToolCallId(value: string): ToolCallId {
  if (!isToolCallId(value)) {
    throw new Error("tool call id must be a non-empty string");
  }
  return value;
}

export function isReasoningEffortId(value: string): value is ReasoningEffortId {
  return isNonEmptyId(value);
}

export function parseReasoningEffortId(value: string): ReasoningEffortId {
  if (!isReasoningEffortId(value)) {
    throw new Error("reasoning effort id must be a non-empty string");
  }
  return value;
}
