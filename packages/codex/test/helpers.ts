import { execFileSync, spawn, spawnSync } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const serverEntryPath = join(packageRoot, "dist", "mcp-server.js");

export function ensureServerBuilt(): void {
  if (!existsSync(serverEntryPath)) {
    execFileSync("pnpm", ["exec", "tsup"], { cwd: packageRoot, stdio: "pipe" });
  }
}

export function findCodexBinary(): string | undefined {
  const candidates = [
    process.env.SUBZERO_CODEX_BIN?.trim(),
    "/tmp/codex-cli-install/node_modules/.bin/codex",
  ].filter((value): value is string => value !== undefined && value.length > 0);
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  const lookup = spawnSync("which", ["codex"], { encoding: "utf8" });
  if (lookup.status !== 0) {
    return undefined;
  }
  const found = lookup.stdout.trim();
  return found.length > 0 ? found : undefined;
}

export function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeTempDir(path: string): void {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

interface PendingRequest {
  readonly resolve: (value: Record<string, unknown>) => void;
  readonly reject: (reason: Error) => void;
}

const RpcFrameSchema = z.object({
  id: z.union([z.string(), z.number().int()]).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

export class McpStdioClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private buffer = "";
  private nextId = 1;
  stderr = "";

  constructor(options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly entry?: string;
    readonly args?: readonly string[];
  }) {
    this.child = spawn(process.execPath, options.args ?? [options.entry ?? serverEntryPath], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => this.onStdout(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      this.stderr += chunk;
    });
    this.child.on("exit", (code) => {
      const error = new Error(`MCP server exited early (code=${String(code)}): ${this.stderr}`);
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
    });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf("\n");
      if (line.length === 0) {
        continue;
      }
      const frame = RpcFrameSchema.parse(JSON.parse(line));
      if (frame.id === undefined || typeof frame.id !== "number") {
        continue;
      }
      const entry = this.pending.get(frame.id);
      if (entry === undefined) {
        continue;
      }
      this.pending.delete(frame.id);
      if (frame.error !== undefined) {
        entry.resolve({ __rpcError: frame.error });
      } else {
        entry.resolve(frame.result ?? {});
      }
    }
  }

  request(method: string, params: Record<string, unknown> = {}, explicitId?: number): Promise<Record<string, unknown>> {
    const id = explicitId ?? this.nextId;
    this.nextId = Math.max(this.nextId, id + 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  async initialize(): Promise<Record<string, unknown>> {
    await this.request("server/discover", {
      _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
    });
    const init = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-codex-test", version: "0.1.0" },
    });
    this.notify("notifications/initialized");
    return init;
  }

  async close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) {
      return;
    }
    this.child.stdin.end();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill("SIGKILL");
        resolve();
      }, 3_000);
      this.child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

export interface RecordedHttpRequest {
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: Record<string, unknown>;
}

export type MockHttpReply =
  | { readonly status?: number; readonly body: unknown; readonly sseEvents?: never }
  | { readonly status?: number; readonly sseEvents: readonly unknown[]; readonly body?: never };

export interface MockHttpServer {
  readonly baseUrl: string;
  readonly requests: RecordedHttpRequest[];
  close(): Promise<void>;
}

export async function startMockHttpServer(
  handler: (request: RecordedHttpRequest, callIndex: number) => MockHttpReply | Promise<MockHttpReply>,
): Promise<MockHttpServer> {
  const requests: RecordedHttpRequest[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      void (async () => {
        try {
          const raw = Buffer.concat(chunks).toString("utf8");
          const body = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
          const record: RecordedHttpRequest = {
            url: req.url ?? "",
            headers: req.headers,
            body,
          };
          const callIndex = requests.length;
          requests.push(record);
          const reply = await handler(record, callIndex);
          res.statusCode = reply.status ?? 200;
          if (reply.sseEvents !== undefined) {
            res.setHeader("content-type", "text/event-stream");
            for (const event of reply.sseEvents) {
              res.write(`data: ${JSON.stringify(event)}\n\n`);
            }
            res.end("data: [DONE]\n\n");
            return;
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(reply.body));
        } catch (error: unknown) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          );
        }
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("mock server failed to bind a TCP port");
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export function openAiSseReply(output: readonly Record<string, unknown>[]): MockHttpReply {
  const responseId = `resp_${randomUUID()}`;
  return {
    sseEvents: [
      { type: "response.created", response: { id: responseId, status: "in_progress", output: [] } },
      ...output.map((item, output_index) => ({ type: "response.output_item.done", output_index, item })),
      {
        type: "response.completed",
        response: {
          id: responseId,
          status: "completed",
          output,
          usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
        },
      },
    ],
  };
}

export function openAiNamespacedToolCallReply(
  namespace: string,
  name: string,
  callId: string,
  args: Record<string, unknown>,
): MockHttpReply {
  return openAiSseReply([
    {
      type: "function_call",
      id: `fc_${callId}`,
      call_id: callId,
      namespace,
      name,
      arguments: JSON.stringify(args),
    },
  ]);
}

export function openAiTextReply(text: string, usage: Record<string, unknown> = {}): MockHttpReply {
  return {
    body: {
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
      usage: { input_tokens: 100, output_tokens: 20, ...usage },
    },
  };
}

export function openAiBashReply(
  callId: string,
  command: string,
  options: { readonly timeoutS?: number; readonly usage?: Record<string, unknown> } = {},
): MockHttpReply {
  return {
    body: {
      status: "completed",
      output: [
        {
          type: "function_call",
          call_id: callId,
          name: "bash",
          arguments: JSON.stringify({
            command,
            description: `Run ${callId}`,
            ...(options.timeoutS === undefined ? {} : { timeout_s: options.timeoutS }),
          }),
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20, ...options.usage },
    },
  };
}

export function openAiChatTextReply(text: string, usage: Record<string, unknown> = {}): MockHttpReply {
  return {
    body: {
      choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 20, ...usage },
    },
  };
}

export function openAiChatBashReply(
  callId: string,
  command: string,
  options: { readonly timeoutS?: number; readonly usage?: Record<string, unknown> } = {},
): MockHttpReply {
  return {
    body: {
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: callId,
                type: "function",
                function: {
                  name: "bash",
                  arguments: JSON.stringify({
                    command,
                    description: `Run ${callId}`,
                    ...(options.timeoutS === undefined ? {} : { timeout_s: options.timeoutS }),
                  }),
                },
              },
            ],
          },
          finish_reason: "tool_calls",
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 20, ...options.usage },
    },
  };
}

export function extractRpcText(result: Record<string, unknown>): string {
  const parsed = z
    .object({
      content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
      isError: z.boolean().optional(),
    })
    .parse(result);
  return parsed.content.map((part) => part.text).join("\n");
}

export const resolvePath = resolve;
