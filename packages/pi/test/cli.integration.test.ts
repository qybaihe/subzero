import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Theme, initTheme } from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  SubagentParamsSchema,
  SubagentToolDetailsSchema,
  createSubagentRenderCall,
  renderSubagentResult,
  type SubagentRenderCall,
} from "../src/index.js";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(PACKAGE_ROOT, "..", "..");
const EXTENSION_ENTRY = join(PACKAGE_ROOT, "dist", "index.js");
const INSTALLED_PI_BIN = "/opt/homebrew/bin/pi";
const PI_BIN = process.env.SUBZERO_PI_BIN ?? (existsSync(INSTALLED_PI_BIN) ? INSTALLED_PI_BIN : "pi");
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

type RenderContext = Parameters<SubagentRenderCall>[2];

const ToolCallSchema = z.looseObject({
  id: z.string(),
  type: z.string(),
  function: z.looseObject({
    name: z.string(),
    arguments: z.string(),
  }),
});

const ChatMessageSchema = z.looseObject({
  role: z.string(),
  content: z.union([z.string(), z.array(z.unknown())]).nullish(),
  tool_calls: z.array(ToolCallSchema).optional(),
  tool_call_id: z.string().optional(),
});

const ChatCompletionRequestSchema = z.looseObject({
  model: z.string(),
  messages: z.array(ChatMessageSchema),
  tools: z
    .array(
      z.looseObject({
        type: z.string(),
        function: z.looseObject({ name: z.string() }),
      }),
    )
    .optional(),
});

const ToolResultContentSchema = z.array(z.looseObject({ type: z.literal("text"), text: z.string() }));

const AgentToolResultWireSchema = z.looseObject({
  content: ToolResultContentSchema,
  details: z.unknown().optional(),
});

const JsonlEventSchema = z.looseObject({ type: z.string() });

const ToolExecutionStartSchema = z.looseObject({
  type: z.literal("tool_execution_start"),
  toolCallId: z.string(),
  toolName: z.string(),
  args: z.unknown(),
});

const ToolExecutionUpdateSchema = z.looseObject({
  type: z.literal("tool_execution_update"),
  toolCallId: z.string(),
  toolName: z.string(),
  args: z.unknown(),
  partialResult: AgentToolResultWireSchema,
});

const ToolExecutionEndSchema = z.looseObject({
  type: z.literal("tool_execution_end"),
  toolCallId: z.string(),
  toolName: z.string(),
  result: AgentToolResultWireSchema,
  isError: z.boolean(),
});

interface MockModelState {
  requestCount: number;
  parentCalls: number;
  childCalls: number;
  childSawBashOutput: boolean;
  parentSawHandoffAndMeter: boolean;
}

interface MockServerHandle {
  readonly server: Server;
  readonly baseUrl: string;
  readonly state: MockModelState;
}

interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectBody);
  });
}

function writeSse(res: ServerResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sendToolCallResponse(
  res: ServerResponse,
  model: string,
  call: { id: string; name: string; arguments: string },
  usage: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } },
): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  writeSse(res, {
    id: `chatcmpl-${call.id}`,
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [
      {
        index: 0,
        delta: {
          role: "assistant",
          tool_calls: [{ index: 0, id: call.id, type: "function", function: { name: call.name, arguments: call.arguments } }],
        },
        finish_reason: "tool_calls",
      },
    ],
  });
  writeSse(res, {
    id: `chatcmpl-${call.id}`,
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [],
    usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens },
  });
  res.write("data: [DONE]\n\n");
  res.end();
}

function sendTextResponse(
  res: ServerResponse,
  model: string,
  id: string,
  textChunks: readonly string[],
  usage: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number } },
): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const delta of textChunks) {
    writeSse(res, {
      id,
      object: "chat.completion.chunk",
      created: 1_700_000_000,
      model,
      choices: [{ index: 0, delta: { role: "assistant", content: delta }, finish_reason: null }],
    });
  }
  writeSse(res, {
    id,
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens },
  });
  res.write("data: [DONE]\n\n");
  res.end();
}

async function startMockOpenAiServer(): Promise<MockServerHandle> {
  const state: MockModelState = {
    requestCount: 0,
    parentCalls: 0,
    childCalls: 0,
    childSawBashOutput: false,
    parentSawHandoffAndMeter: false,
  };
  const server = createServer((req, res) => {
    void (async () => {
      if (req.method === "GET" && req.url?.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "mock-subzero-model", object: "model", created: 0, owned_by: "mock" }] }));
        return;
      }
      if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const raw = await readRequestBody(req);
      const parsed = ChatCompletionRequestSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: parsed.error.message, type: "invalid_request_error" } }));
        return;
      }
      const body = parsed.data;
      state.requestCount += 1;
      const toolNames = (body.tools ?? []).map((tool) => tool.function.name);
      const isParent = toolNames.includes("subagent");
      const toolMessages = body.messages.filter((message) => message.role === "tool");
      const lastToolText = toolMessages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");

      if (isParent && toolMessages.length === 0) {
        state.parentCalls += 1;
        sendToolCallResponse(
          res,
          body.model,
          {
            id: `call_subagent_${state.requestCount}`,
            name: "subagent",
            arguments: JSON.stringify({
              description: "Write CLI proof",
              name: "cli-proof",
              prompt: "Write cli-proof.txt with content pi-cli-ok using bash, then report its contents.",
            }),
          },
          { prompt_tokens: 800, completion_tokens: 40 },
        );
        return;
      }
      if (isParent) {
        state.parentCalls += 1;
        state.parentSawHandoffAndMeter =
          lastToolText.includes("Created cli-proof.txt containing pi-cli-ok.") && lastToolText.includes("[harness] turn 2");
        sendTextResponse(res, body.model, `chatcmpl-parent-${state.requestCount}`, ["Delegation complete."], {
          prompt_tokens: 1_500,
          completion_tokens: 20,
        });
        return;
      }
      if (toolMessages.length === 0) {
        state.childCalls += 1;
        sendToolCallResponse(
          res,
          body.model,
          {
            id: `call_bash_${state.requestCount}`,
            name: "bash",
            arguments: JSON.stringify({
              command: "printf 'pi-cli-ok' > cli-proof.txt && cat cli-proof.txt",
              timeout_s: 10,
              description: "Write and read cli-proof.txt",
            }),
          },
          { prompt_tokens: 1_000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 200, cache_write_tokens: 100 } },
        );
        return;
      }
      state.childCalls += 1;
      state.childSawBashOutput = lastToolText.includes("pi-cli-ok");
      sendTextResponse(
        res,
        body.model,
        `chatcmpl-child-${state.requestCount}`,
        ["Created cli-proof.txt ", "containing pi-cli-ok."],
        { prompt_tokens: 1_200, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 300 } },
      );
    })().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
      }
      res.end(JSON.stringify({ error: { message, type: "server_error" } }));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Mock server did not bind to a TCP port");
  }
  const port = address.port;
  return { server, baseUrl: `http://127.0.0.1:${port}/v1`, state };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolveClose, rejectClose) => {
    server.close((error) => (error === undefined ? resolveClose() : rejectClose(error)));
    server.closeAllConnections();
  });
}

function runPi(args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number }): Promise<CliResult> {
  const timeoutMs = options.timeoutMs ?? 45_000;
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(PI_BIN, args, { cwd: options.cwd, env: options.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      rejectRun(new Error(`pi timed out after ${timeoutMs}ms\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, timeoutMs);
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
      rejectRun(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolveRun({ code: code ?? -1, stdout, stderr });
    });
  });
}

function parseJsonlEvents(stdout: string): z.infer<typeof JsonlEventSchema>[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JsonlEventSchema.parse(JSON.parse(line)));
}

function createIsolatedAgentEnv(baseDir: string, baseUrl: string): { agentDir: string; workdir: string; env: NodeJS.ProcessEnv } {
  const agentDir = join(baseDir, "agent");
  const workdir = join(baseDir, "work");
  const sessionDir = join(baseDir, "sessions");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(workdir, { recursive: true });
  mkdirSync(sessionDir, { recursive: true });
  writeFileSync(
    join(agentDir, "models.json"),
    JSON.stringify(
      {
        providers: {
          "mock-openai": {
            baseUrl,
            api: "openai-completions",
            apiKey: "subzero-mock-key",
            models: [
              {
                id: "mock-subzero-model",
                name: "Mock Subzero Model",
                reasoning: false,
                input: ["text"],
                cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2.5 },
                contextWindow: 200_000,
                maxTokens: 8_192,
              },
            ],
          },
        },
      },
      null,
      2,
    ),
  );
  return {
    agentDir,
    workdir,
    env: {
      ...process.env,
      PI_CODING_AGENT_DIR: agentDir,
      PI_CODING_AGENT_SESSION_DIR: sessionDir,
      PI_OFFLINE: "1",
      NO_COLOR: "1",
    },
  };
}

function createCliRenderContext(args: z.infer<typeof SubagentParamsSchema>, expanded: boolean): RenderContext {
  return {
    args,
    toolCallId: "cli-render",
    invalidate: () => undefined,
    lastComponent: undefined,
    state: {},
    cwd: PACKAGE_ROOT,
    executionStarted: true,
    argsComplete: true,
    isPartial: false,
    expanded,
    showImages: false,
    isError: false,
    durationMs: 100,
    outputPad: 1,
    keyText: () => "ctrl+o",
    keyHint: (_id, description) => `ctrl+o ${description}`,
  };
}

function plainTheme(): Theme {
  return new Theme(
    {
      accent: 4,
      border: 8,
      borderAccent: 4,
      borderMuted: 8,
      success: 2,
      error: 1,
      warning: 3,
      muted: 7,
      dim: 8,
      text: 7,
      thinkingText: 7,
      userMessageText: 7,
      customMessageText: 7,
      customMessageLabel: 4,
      toolTitle: 7,
      toolOutput: 7,
      mdHeading: 3,
      mdLink: 4,
      mdLinkUrl: 7,
      mdCode: 4,
      mdCodeBlock: 2,
      mdCodeBlockBorder: 7,
      mdQuote: 7,
      mdQuoteBorder: 7,
      mdHr: 7,
      mdListBullet: 4,
      toolDiffAdded: 2,
      toolDiffRemoved: 1,
      toolDiffContext: 7,
      syntaxComment: 7,
      syntaxKeyword: 4,
      syntaxFunction: 3,
      syntaxVariable: 6,
      syntaxString: 3,
      syntaxNumber: 2,
      syntaxType: 4,
      syntaxOperator: 7,
      syntaxPunctuation: 7,
      thinkingOff: 8,
      thinkingMinimal: 8,
      thinkingLow: 8,
      thinkingMedium: 8,
      thinkingHigh: 8,
      thinkingXhigh: 8,
      bashMode: 2,
    },
    {
      selectedBg: 4,
      userMessageBg: 0,
      customMessageBg: 0,
      toolPendingBg: 0,
      toolSuccessBg: 0,
      toolErrorBg: 1,
    },
    "256color",
    { appearance: "dark" },
  );
}

function stripLines(lines: readonly string[]): string {
  return lines.map((line) => line.replace(ANSI_PATTERN, "").trimEnd()).join("\n");
}

describe("real pi CLI integration", () => {
  let mock: MockServerHandle | undefined;
  let tempRoot: string | undefined;

  beforeAll(async () => {
    if (!existsSync(join(REPO_ROOT, "packages", "core", "dist", "index.js"))) {
      execFileSync("pnpm", ["-C", join(REPO_ROOT, "packages", "core"), "build"], { stdio: "pipe" });
    }
    execFileSync("pnpm", ["-C", PACKAGE_ROOT, "build"], { stdio: "pipe" });
    initTheme("dark", false);
    mock = await startMockOpenAiServer();
    tempRoot = mkdtempSync(join(tmpdir(), "subzero-pi-cli-"));
  }, 90_000);

  afterAll(async () => {
    if (mock !== undefined) {
      await closeServer(mock.server);
      mock = undefined;
    }
    if (tempRoot !== undefined) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = undefined;
    }
  });

  it("verifies the locally installed pi binary version", async () => {
    const version = await runPi(["--version"], { cwd: PACKAGE_ROOT, env: process.env });
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toMatch(/^1\.7\./);
  });

  it("installs via pi install <abs path> and runs subagent -> bash -> handoff + meter in --mode json -p", async () => {
    if (mock === undefined || tempRoot === undefined) {
      throw new Error("integration fixtures not initialized");
    }
    const caseDir = join(tempRoot, "installed");
    const { agentDir, workdir, env } = createIsolatedAgentEnv(caseDir, mock.baseUrl);
    const packagePath = realpathSync(PACKAGE_ROOT);

    const install = await runPi(["install", packagePath], { cwd: workdir, env });
    expect(install.code, `pi install failed:\n${install.stderr}\n${install.stdout}`).toBe(0);
    expect(existsSync(join(agentDir, "settings.json"))).toBe(true);

    const run = await runPi(
      [
        "--mode",
        "json",
        "-p",
        "--offline",
        "--model",
        "mock-openai/mock-subzero-model",
        "Use subagent to write cli-proof.txt.",
      ],
      { cwd: workdir, env },
    );
    expect(run.code, `pi run failed:\n${run.stderr}\n${run.stdout}`).toBe(0);

    expect(readFileSync(join(workdir, "cli-proof.txt"), "utf8")).toBe("pi-cli-ok");
    expect(mock.state.parentCalls).toBe(2);
    expect(mock.state.childCalls).toBe(2);
    expect(mock.state.childSawBashOutput).toBe(true);
    expect(mock.state.parentSawHandoffAndMeter).toBe(true);

    const events = parseJsonlEvents(run.stdout);
    const startRaw = events.find((event) => event.type === "tool_execution_start" && "toolName" in event && event.toolName === "subagent");
    const endRaw = events.find((event) => event.type === "tool_execution_end" && "toolName" in event && event.toolName === "subagent");
    expect(startRaw).toBeDefined();
    expect(endRaw).toBeDefined();
    const start = ToolExecutionStartSchema.parse(startRaw);
    const end = ToolExecutionEndSchema.parse(endRaw);
    expect(end.isError).toBe(false);

    const updates = events
      .filter((event) => event.type === "tool_execution_update")
      .map((event) => ToolExecutionUpdateSchema.parse(event))
      .filter((event) => event.toolName === "subagent");
    expect(updates.length).toBeGreaterThan(0);
    const sawBashActivity = updates.some((update) => {
      const parsed = SubagentToolDetailsSchema.safeParse(update.partialResult.details);
      return parsed.success && parsed.data.children.some((child) => child.activity.includes("Write and read cli-proof.txt"));
    });
    expect(sawBashActivity).toBe(true);

    const details = SubagentToolDetailsSchema.parse(end.result.details);
    expect(details.children[0]?.state).toBe("completed");
    expect(details.children[0]?.meterLine).toContain("[harness] turn 2");
    expect(details.usage.outputTokens).toBe(110);
    expect(details.usage.inputTokens).toBe(2_200);
    expect(details.usage.cachedInputTokens).toBe(500);
    expect(details.usage.costUsd).toBeCloseTo(0.00458, 6);

    const args = SubagentParamsSchema.parse(start.args);
    const theme = plainTheme();
    const callComponent = createSubagentRenderCall("subagent")(args, theme, createCliRenderContext(args, false));
    expect(stripLines(callComponent.render(120))).toContain("subagent Write CLI proof");

    const toolResult = { content: end.result.content, details };
    const collapsed = stripLines(
      renderSubagentResult(toolResult, { expanded: false, isPartial: false }, theme, createCliRenderContext(args, false)).render(140),
    );
    expect(collapsed).toContain("✓ Write CLI proof");
    expect(collapsed).toContain("Total: $");
    expect(collapsed).toContain("Total: $0.0046 · in 2.2k (cached 500)");
    expect(collapsed).toContain("out 110");

    const expanded = stripLines(
      renderSubagentResult(toolResult, { expanded: true, isPartial: false }, theme, createCliRenderContext(args, true)).render(140),
    );
    expect(expanded).toContain("Created cli-proof.txt containing pi-cli-ok.");
    expect(expanded).toContain("[harness] turn 2 | context");
  }, 90_000);

  it("loads the built extension directly via -e ./dist/index.js", async () => {
    if (mock === undefined || tempRoot === undefined) {
      throw new Error("integration fixtures not initialized");
    }
    const caseDir = join(tempRoot, "explicit-extension");
    const { workdir, env } = createIsolatedAgentEnv(caseDir, mock.baseUrl);
    const run = await runPi(
      [
        "--mode",
        "json",
        "-p",
        "--offline",
        "--no-extensions",
        "-e",
        EXTENSION_ENTRY,
        "--model",
        "mock-openai/mock-subzero-model",
        "Use subagent to write cli-proof.txt.",
      ],
      { cwd: workdir, env },
    );
    expect(run.code, `pi -e run failed:\n${run.stderr}\n${run.stdout}`).toBe(0);
    expect(readFileSync(join(workdir, "cli-proof.txt"), "utf8")).toBe("pi-cli-ok");
    const events = parseJsonlEvents(run.stdout);
    const end = ToolExecutionEndSchema.parse(
      events.find((event) => event.type === "tool_execution_end" && "toolName" in event && event.toolName === "subagent"),
    );
    expect(end.isError).toBe(false);
    expect(end.result.content[0]?.text).toContain("Created cli-proof.txt containing pi-cli-ok.");
    expect(end.result.content[0]?.text).toContain("[harness] turn 2");
  }, 90_000);
});
