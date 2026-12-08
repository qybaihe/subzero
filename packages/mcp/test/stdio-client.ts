import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { z } from "zod";

const JsonRpcMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number().int(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number().int(),
      message: z.string(),
    })
    .optional(),
});

export interface StdioMcpClient {
  request(method: string, params?: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  notifications(): readonly { readonly method: string; readonly params: unknown }[];
  stderr(): string;
  close(): Promise<void>;
}

export async function startStdioMcpClient(options: {
  readonly serverPath: string;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd?: string;
}): Promise<StdioMcpClient> {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [options.serverPath], {
    cwd: options.cwd,
    env: options.env,
    stdio: ["pipe", "pipe", "pipe"],
  });

  let buffer = "";
  let stderrText = "";
  let nextId = 1;
  const receivedNotifications: Array<{ readonly method: string; readonly params: unknown }> = [];
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >();

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderrText += chunk;
  });

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line.length > 0) {
        let decoded: unknown;
        try {
          decoded = JSON.parse(line);
        } catch {
          newline = buffer.indexOf("\n");
          continue;
        }
        const parsed = JsonRpcMessageSchema.safeParse(decoded);
        if (!parsed.success) {
          newline = buffer.indexOf("\n");
          continue;
        }
        const id = parsed.data.id;
        if (id === undefined) {
          if (parsed.data.method !== undefined) {
            receivedNotifications.push({ method: parsed.data.method, params: parsed.data.params });
          }
        } else if (typeof id === "number") {
          const entry = pending.get(id);
          if (entry !== undefined) {
            pending.delete(id);
            clearTimeout(entry.timer);
            if (parsed.data.error !== undefined) {
              entry.reject(new Error(`MCP error ${parsed.data.error.code}: ${parsed.data.error.message}`));
            } else {
              entry.resolve(parsed.data.result);
            }
          }
        }
      }
      newline = buffer.indexOf("\n");
    }
  });

  const send = (message: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };

  return {
    request(method: string, params?: unknown): Promise<unknown> {
      const id = nextId;
      nextId += 1;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Timed out waiting for MCP response to ${method} (stderr: ${stderrText})`));
        }, 30_000);
        pending.set(id, { resolve, reject, timer });
        send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
      });
    },
    notify(method: string, params?: unknown): void {
      send({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
    },
    notifications(): readonly { readonly method: string; readonly params: unknown }[] {
      return receivedNotifications;
    },
    stderr(): string {
      return stderrText;
    },
    async close(): Promise<void> {
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error("client closed"));
      }
      pending.clear();
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 3_000);
        child.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
        child.stdin.end();
        child.kill("SIGTERM");
      });
    },
  };
}
