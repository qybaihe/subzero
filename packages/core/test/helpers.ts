import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  BashRequest,
  BashResult,
  ModelRequest,
  ModelResponse,
  ModelRoute,
  SubzeroHost,
  TokenUsage,
} from "../src/index.js";

export function createTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeTempDir(path: string): void {
  rmSync(path, { recursive: true, force: true });
}

export function makeUsage(overrides: Partial<TokenUsage> = {}): TokenUsage {
  return {
    inputTokens: 100,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 20,
    ...overrides,
  };
}

export function textResponse(text: string, usage: TokenUsage = makeUsage()): ModelResponse {
  return {
    type: "completed",
    items: [{ type: "message", role: "assistant", content: text }],
    usage,
  };
}

export interface ScriptedCall {
  readonly callId: string;
  readonly command: string;
  readonly timeout_s?: number;
  readonly description?: string;
}

export function bashCallResponse(calls: readonly ScriptedCall[], usage: TokenUsage = makeUsage()): ModelResponse {
  return {
    type: "completed",
    items: calls.map((call) => ({
      type: "tool_call",
      callId: call.callId,
      name: "bash",
      arguments: JSON.stringify({
        command: call.command,
        description: call.description ?? `Run ${call.callId}`,
        ...(call.timeout_s === undefined ? {} : { timeout_s: call.timeout_s }),
      }),
    })),
    usage,
  };
}

export interface FakeHostOptions {
  readonly route?: ModelRoute;
  readonly callModel: (request: ModelRequest, callIndex: number) => Promise<ModelResponse> | ModelResponse;
  readonly execBash?: (request: BashRequest, callIndex: number) => Promise<BashResult> | BashResult;
  readonly now?: () => number;
}

export interface FakeHost extends SubzeroHost {
  readonly modelRequests: ModelRequest[];
  readonly bashRequests: BashRequest[];
}

export function createFakeHost(options: FakeHostOptions): FakeHost {
  const modelRequests: ModelRequest[] = [];
  const bashRequests: BashRequest[] = [];
  return {
    route: options.route ?? { provider: "openai", model: "gpt-6-astra", contextWindow: 200_000 },
    modelRequests,
    bashRequests,
    async callModel(request: ModelRequest): Promise<ModelResponse> {
      const index = modelRequests.length;
      modelRequests.push(request);
      return options.callModel(request, index);
    },
    async execBash(request: BashRequest): Promise<BashResult> {
      const index = bashRequests.length;
      bashRequests.push(request);
      if (options.execBash !== undefined) {
        return options.execBash(request, index);
      }
      return { type: "exited", output: `ok:${request.command}`, exitCode: 0 };
    },
    ...(options.now === undefined ? {} : { now: options.now }),
  };
}
