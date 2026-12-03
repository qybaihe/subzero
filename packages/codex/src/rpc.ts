import { z } from "zod";

export const JsonRpcIdSchema = z.union([z.string(), z.number().int()]);
export type JsonRpcId = z.infer<typeof JsonRpcIdSchema>;

const IncomingMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: JsonRpcIdSchema.optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

export type IncomingMessage = z.infer<typeof IncomingMessageSchema>;

export interface JsonRpcError {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

export const RPC_PARSE_ERROR = -32_700;
export const RPC_INVALID_REQUEST = -32_600;
export const RPC_METHOD_NOT_FOUND = -32_601;
export const RPC_INVALID_PARAMS = -32_602;
export const RPC_INTERNAL_ERROR = -32_603;

export function serializeResponse(id: JsonRpcId | null, outcome: { result: unknown } | { error: JsonRpcError }): string {
  const payload =
    "result" in outcome
      ? { jsonrpc: "2.0", id, result: outcome.result }
      : { jsonrpc: "2.0", id, error: outcome.error };
  return `${JSON.stringify(payload)}\n`;
}

export function parseIncomingLine(line: string): { message: IncomingMessage } | { error: JsonRpcError } {
  let decoded: unknown;
  try {
    decoded = JSON.parse(line);
  } catch {
    return { error: { code: RPC_PARSE_ERROR, message: "Parse error: invalid JSON" } };
  }
  const parsed = IncomingMessageSchema.safeParse(decoded);
  if (!parsed.success) {
    return { error: { code: RPC_INVALID_REQUEST, message: "Invalid Request: expected a JSON-RPC 2.0 message" } };
  }
  return { message: parsed.data };
}

export function createLineWriter(write: (chunk: string) => unknown): {
  send(id: JsonRpcId | null, outcome: { result: unknown } | { error: JsonRpcError }): void;
} {
  return {
    send(id, outcome) {
      write(serializeResponse(id, outcome));
    },
  };
}
