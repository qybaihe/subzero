import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INSTALL_PATH = join(PLUGIN_ROOT, "scripts/install.mjs");
const KIMI_CANDIDATES = [
  process.env.KIMI_BIN,
  "/opt/homebrew/bin/kimi",
  "/usr/local/bin/kimi",
].filter((value): value is string => typeof value === "string" && value.length > 0);

const ChatRequestSchema = z.object({
  model: z.string(),
  stream: z.boolean().optional(),
  tools: z
    .array(z.object({ function: z.object({ name: z.string() }).passthrough() }).passthrough())
    .optional(),
  messages: z.array(
    z
      .object({
        role: z.string(),
        content: z.union([z.string(), z.array(z.unknown()), z.null()]).optional(),
        tool_calls: z
          .array(
            z
              .object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              })
              .passthrough(),
          )
          .optional(),
        tool_call_id: z.string().optional(),
      })
      .passthrough(),
  ),
});

type ChatRequest = z.infer<typeof ChatRequestSchema>;

const StreamEventSchema = z
  .object({
    role: z.string().optional(),
    type: z.string().optional(),
    content: z.unknown().optional(),
  })
  .passthrough();

interface MockTrace {
  readonly parentToolNames: string[];
  parentSystemPrompt: string;
  agentDenyReason: string;
  delegateToolOutput: string;
  delegateCalled: boolean;
  subagentBashCalled: boolean;
}

interface CliResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function findKimiBinary(): string | undefined {
  for (const candidate of KIMI_CANDIDATES) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const version = execFileSync(candidate, ["--version"], { encoding: "utf8" }).trim();
      if (/^2\.\d+\.\d+/.test(version)) {
        return candidate;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

function ensureBuilt(): void {
  if (!existsSync(join(PLUGIN_ROOT, "dist", "mcp-server.js"))) {
    execFileSync("pnpm", ["-C", PLUGIN_ROOT, "build"], { stdio: "pipe" });
  }
}

function runProcess(
  command: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly timeoutMs?: number },
): Promise<CliResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs ?? 45_000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Process timed out: ${command} ${args.join(" ")}\n${stderr}`));
        return;
      }
      resolvePromise({ code, stdout, stderr });
    });
  });
}

function lastToolResult(request: ChatRequest): { readonly toolName: string; readonly content: string } | undefined {
  for (let i = request.messages.length - 1; i >= 0; i -= 1) {
    const message = request.messages[i];
    if (message?.role !== "tool" || message.tool_call_id === undefined) {
      continue;
    }
    const callId = message.tool_call_id;
    for (let j = i - 1; j >= 0; j -= 1) {
      const call = request.messages[j]?.tool_calls?.find((entry) => entry.id === callId);
      if (call !== undefined) {
        return {
          toolName: call.function.name,
          content: typeof message.content === "string" ? message.content : "",
        };
      }
    }
    return undefined;
  }
  return undefined;
}

function writeSseResponse(
  res: ServerResponse,
  model: string,
  delta: Record<string, unknown>,
  finishReason: string,
): void {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const chunk = (payload: Record<string, unknown>): string =>
    `data: ${JSON.stringify({
      id: "chatcmpl-mock",
      object: "chat.completion.chunk",
      created: 1_700_000_000,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: null }],
      ...payload,
    })}\n\n`;
  res.write(chunk({ choices: [{ index: 0, delta, finish_reason: null }] }));
  res.write(
    chunk({
      choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
      usage: {
        prompt_tokens: 64,
        completion_tokens: 16,
        total_tokens: 80,
        prompt_tokens_details: { cached_tokens: 8 },
      },
    }),
  );
  res.end("data: [DONE]\n\n");
}

function createMockProvider(trace: MockTrace, workdir: string): Server {
  return createServer((req, res) => {
    void (async () => {
      let body = "";
      for await (const chunk of req) {
        body += String(chunk);
      }
      if (req.method !== "POST" || req.url?.endsWith("/chat/completions") !== true) {
        res.writeHead(404).end();
        return;
      }
      const request = ChatRequestSchema.parse(JSON.parse(body));
      const toolResult = lastToolResult(request);

      if (request.model === "mock-subagent") {
        if (toolResult === undefined) {
          trace.subagentBashCalled = true;
          const args = JSON.stringify({
            command: "printf 'subzero-cli-verified\\n' > delegated.txt",
            description: "Write verification file",
            timeout_s: 10,
          });
          writeSseResponse(
            res,
            request.model,
            {
              role: "assistant",
              tool_calls: [{ index: 0, id: "sub_call_1", type: "function", function: { name: "bash", arguments: args } }],
            },
            "tool_calls",
          );
          return;
        }
        writeSseResponse(
          res,
          request.model,
          { role: "assistant", content: "Created delegated.txt with subzero-cli-verified." },
          "stop",
        );
        return;
      }

      if (trace.parentToolNames.length === 0) {
        trace.parentToolNames.push(...(request.tools ?? []).map((tool) => tool.function.name));
      }
      const systemMessage = request.messages.find((message) => message.role === "system");
      if (trace.parentSystemPrompt.length === 0 && typeof systemMessage?.content === "string") {
        trace.parentSystemPrompt = systemMessage.content;
      }

      if (toolResult === undefined) {
        const args = JSON.stringify({
          description: "write delegated file",
          prompt: "Create delegated.txt containing subzero-cli-verified in the current workspace.",
        });
        writeSseResponse(
          res,
          request.model,
          {
            role: "assistant",
            tool_calls: [{ index: 0, id: "parent_call_1", type: "function", function: { name: "Agent", arguments: args } }],
          },
          "tool_calls",
        );
        return;
      }

      if (toolResult.toolName === "Agent") {
        trace.agentDenyReason = toolResult.content;
        const args = JSON.stringify({
          task: "Create delegated.txt containing subzero-cli-verified in the current workspace and verify it exists.",
          workdir,
        });
        writeSseResponse(
          res,
          request.model,
          {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "parent_call_2",
                type: "function",
                function: { name: "mcp__subzero__delegate", arguments: args },
              },
            ],
          },
          "tool_calls",
        );
        return;
      }

      if (toolResult.toolName === "mcp__subzero__delegate") {
        trace.delegateCalled = true;
        trace.delegateToolOutput = toolResult.content;
      }

      writeSseResponse(
        res,
        request.model,
        { role: "assistant", content: "Delegated file created via mcp__subzero__delegate." },
        "stop",
      );
    })().catch((error: unknown) => {
      res.writeHead(500).end(error instanceof Error ? error.message : String(error));
    });
  });
}

const kimiBin = findKimiBinary();

describe.skipIf(kimiBin === undefined)("real Kimi Code v2.8 CLI integration", () => {
  const tempDirs: string[] = [];
  let server: Server | undefined;

  beforeAll(async () => {
    ensureBuilt();
  });

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    if (server !== undefined) {
      const active = server;
      server = undefined;
      active.closeAllConnections();
      await new Promise<void>((resolveClose) => active.close(() => resolveClose()));
    }
  });

  afterAll(() => {
    server?.closeAllConnections();
  });

  it("passes doctor, installs via scripts/install.mjs, reroutes Agent to mcp__subzero__delegate, and writes the file", async () => {
    const home = mkdtempSync(join(tmpdir(), "subzero-kimi-e2e-home-"));
    const workdir = mkdtempSync(join(tmpdir(), "subzero-kimi-e2e-wd-"));
    tempDirs.push(home, workdir);

    const trace: MockTrace = {
      parentToolNames: [],
      parentSystemPrompt: "",
      agentDenyReason: "",
      delegateToolOutput: "",
      delegateCalled: false,
      subagentBashCalled: false,
    };
    server = createMockProvider(trace, workdir);
    await new Promise<void>((resolveListen) => server?.listen(0, "127.0.0.1", () => resolveListen()));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Mock provider did not bind to a TCP port");
    }
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;

    writeFileSync(
      join(home, "config.toml"),
      [
        'default_model = "mock-parent"',
        'default_provider = "local-mock"',
        'default_permission_mode = "auto"',
        "",
        "[providers.local-mock]",
        'type = "openai"',
        `base_url = "${baseUrl}"`,
        'api_key = "mock-key"',
        "",
        '[models."mock-parent"]',
        'provider = "local-mock"',
        'model = "mock-parent"',
        "max_context_size = 131072",
        "max_output_size = 16384",
        'capabilities = ["tools"]',
        "",
      ].join("\n"),
    );

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      KIMI_CODE_HOME: home,
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: baseUrl,
      SUBZERO_API_KEY: "mock-key",
      SUBZERO_MODEL: "mock-subagent",
    };

    const doctor = await runProcess(kimiBin ?? "kimi", ["doctor"], { cwd: workdir, env });
    expect(doctor.code).toBe(0);
    expect(doctor.stdout).toContain("All checked config files are valid.");

    const install = await runProcess(process.execPath, [INSTALL_PATH, "--route-agent"], { cwd: workdir, env });
    expect(install.code).toBe(0);
    expect(install.stderr).toBe("");

    const run = await runProcess(
      kimiBin ?? "kimi",
      ["-p", "Delegate creating delegated.txt to a subagent.", "--output-format", "stream-json"],
      { cwd: workdir, env },
    );
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);

    const events = run.stdout
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => StreamEventSchema.parse(JSON.parse(line)));
    expect(events.some((event) => event.type === "system.version")).toBe(true);

    expect(readFileSync(join(workdir, "delegated.txt"), "utf8")).toBe("subzero-cli-verified\n");
    expect(trace.parentToolNames).toContain("mcp__subzero__delegate");
    expect(trace.parentToolNames).not.toContain("mcp__plugin-subzero_subzero__delegate");
    expect(trace.parentSystemPrompt).toContain("freehand");
    expect(trace.agentDenyReason).toContain("Subzero routed this delegation to the minimal FreeHand loop.");
    expect(trace.agentDenyReason).toContain("mcp__subzero__delegate");
    expect(trace.delegateCalled).toBe(true);
    expect(trace.subagentBashCalled).toBe(true);
    expect(trace.delegateToolOutput).toContain("status: completed");
    expect(trace.delegateToolOutput).toContain("[harness]");
  }, 60_000);
});
