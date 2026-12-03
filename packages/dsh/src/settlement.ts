import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { SubagentResult, SubagentRun, SubagentStopReason } from "@deepseek-ai/dsh-subagent";

const MAX_SUBAGENT_DIAGNOSTIC_BYTES = 4_096;
const DIAGNOSTIC_TRUNCATION_SUFFIX = "\n[diagnostic truncated]";
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

export function limitSubagentDiagnostic(diagnostic: string): string {
  const bytes = utf8Encoder.encode(diagnostic);
  if (bytes.byteLength <= MAX_SUBAGENT_DIAGNOSTIC_BYTES) {
    return diagnostic;
  }
  const suffixBytes = utf8Encoder.encode(DIAGNOSTIC_TRUNCATION_SUFFIX).byteLength;
  let prefixBytes = MAX_SUBAGENT_DIAGNOSTIC_BYTES - suffixBytes;
  while (prefixBytes > 0 && ((bytes[prefixBytes] ?? 0) & 0b1100_0000) === 0b1000_0000) {
    prefixBytes -= 1;
  }
  return utf8Decoder.decode(bytes.subarray(0, prefixBytes)) + DIAGNOSTIC_TRUNCATION_SUFFIX;
}

function normalizeDiagnostic(result: SubagentResult): SubagentResult {
  return result.diagnostic === undefined
    ? result
    : { ...result, diagnostic: limitSubagentDiagnostic(result.diagnostic) };
}

export interface RunResultSettlement {
  readonly attempt: () => Promise<SubagentResult>;
  readonly collectOutput: () => readonly ContentBlock[];
  readonly collectDiagnostic?: () => string | undefined;
  readonly cancelled: () => boolean;
  readonly onError?: (error: Error, stopReason: SubagentStopReason) => void;
  readonly signal: AbortSignal;
  readonly onAbort: () => void;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export async function settleRunResult(parts: RunResultSettlement): Promise<SubagentResult> {
  try {
    const result = await parts.attempt();
    return parts.cancelled()
      ? { output: parts.collectOutput(), stopReason: "aborted" }
      : normalizeDiagnostic(result);
  } catch (error: unknown) {
    if (parts.cancelled()) {
      return { output: parts.collectOutput(), stopReason: "aborted" };
    }
    try {
      parts.onError?.(toError(error), "error");
    } catch {}
    const collected = parts.collectDiagnostic?.();
    const diagnostic = collected === undefined ? undefined : limitSubagentDiagnostic(collected);
    return {
      output: parts.collectOutput(),
      ...(diagnostic === undefined ? {} : { diagnostic }),
      stopReason: "error",
    };
  } finally {
    parts.signal.removeEventListener("abort", parts.onAbort);
  }
}

export interface RunHandleParts {
  readonly id: SubagentRun["id"];
  readonly result: Promise<SubagentResult>;
  readonly signal: AbortSignal;
  readonly onAbort: () => void;
  readonly requestCancel: () => void;
  readonly teardown: () => Promise<void>;
}

export function createRunHandle(parts: RunHandleParts): SubagentRun {
  let disposal: Promise<void> | undefined;
  return {
    id: parts.id,
    result: parts.result,
    dispose(): Promise<void> {
      if (disposal !== undefined) {
        return disposal;
      }
      parts.signal.removeEventListener("abort", parts.onAbort);
      parts.requestCancel();
      disposal = parts.teardown();
      return disposal;
    },
  };
}
