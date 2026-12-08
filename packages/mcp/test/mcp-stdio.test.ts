import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTranscriptJson, validateTranscriptPairs } from "@subzero/core";
import { z } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import { startStdioMcpClient } from "./stdio-client.js";
import type { StdioMcpClient } from "./stdio-client.js";

const SERVER_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");

const ToolInfoSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  inputSchema: z.object({
    type: z.string(),
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).optional(),
  }),
});

const ToolsListSchema = z.object({
  tools: z.array(ToolInfoSchema),
});

const ToolCallResultSchema = z.object({
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1),
  isError: z.boolean().optional(),
});

const RecordedBodySchema = z.object({
  model: z.string(),
  stream: z.boolean(),
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.unknown(),
      tool_calls: z.unknown().optional(),
    }),
  ),
});

interface RecordedRequest {
  readonly body: z.infer<typeof RecordedBodySchema>;
}

function sendSse(res: ServerResponse, chunks: readonly unknown[]): void {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const chunk of chunks) {
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  }
  res.write("data: [DONE]\n\n");
  res.end();
}

function textChunks(text: string, inputTokens: number, outputTokens: number): unknown[] {
  return [
    { choices: [{ delta: { content: text }, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    { choices: [], usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens } },
  ];
}

function bashCallChunks(callId: string, command: string, description: string): unknown[] {
  const args = JSON.stringify({ command, description });
  return [
    {
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, id: callId, function: { name: "bash", arguments: args.slice(0, 20) } }],
          },
          finish_reason: null,
        },
      ],
    },
    {
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, function: { arguments: args.slice(20) } }],
          },
          finish_reason: null,
        },
      ],
    },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    { choices: [], usage: { prompt_tokens: 500, completion_tokens: 40 } },
  ];
}

function messageTextContent(message: { content: unknown }): string {
  if (typeof message.content === "string") {
    return message.content;
  }
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) =>
        typeof part === "object" && part !== null && "text" in part && typeof part.text === "string" ? part.text : "",
      )
      .join("\n");
  }
  return "";
}

describe("@subzero/mcp stdio server", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await cleanup();
    }
  });

  const makeWorkdir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "subzero-mcp-e2e-"));
    cleanups.push(() => {
      rmSync(dir, { recursive: true, force: true });
      return Promise.resolve();
    });
    return dir;
  };

  const makeMockServer = async (
    handle: (req: RecordedRequest, res: ServerResponse, callIndex: number) => void,
  ): Promise<{ baseUrl: string; calls: RecordedRequest[] }> => {
    const calls: RecordedRequest[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const body = RecordedBodySchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        const recorded: RecordedRequest = { body };
        calls.push(recorded);
        handle(recorded, res, calls.length);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("expected TCP server address");
    }
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    );
    return { baseUrl: `http://127.0.0.1:${address.port}/v1`, calls };
  };

  const makeClient = async (env: Record<string, string>): Promise<StdioMcpClient> => {
    const baseEnv = { ...process.env };
    delete baseEnv.SUBZERO_POLICY;
    const client = await startStdioMcpClient({
      serverPath: SERVER_PATH,
      env: { ...baseEnv, ...env },
    });
    cleanups.push(() => client.close());
    return client;
  };

  it("negotiates server/discover, initialize, ping, and lists the delegate tool", async () => {
    const client = await makeClient({ SUBZERO_API_BASE: "http://127.0.0.1:1/v1" });
    const discover = await client.request("server/discover", {});
    expect(discover).toEqual({});

    const init = await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-test", version: "1.0.0" },
    });
    expect(init).toMatchObject({ serverInfo: { name: "subzero" } });
    client.notify("notifications/initialized");

    const pong = await client.request("ping");
    expect(pong).toEqual({});

    const listed = ToolsListSchema.parse(await client.request("tools/list"));
    expect(listed.tools).toHaveLength(1);
    const delegate = listed.tools[0];
    expect(delegate?.name).toBe("delegate");
    expect(Object.keys(delegate?.inputSchema.properties ?? {}).sort()).toEqual([
      "isolation",
      "max_cost_usd",
      "max_duration_s",
      "max_turns",
      "model",
      "task",
      "tasks",
      "workdir",
    ]);
    expect(delegate?.inputSchema.required ?? []).toEqual([]);
  });

  it("runs a real bash subagent loop over stdio and returns the summary and final meter line", async () => {
    const workdir = makeWorkdir();
    const mock = await makeMockServer((req, res, callIndex) => {
      if (callIndex === 1) {
        expect(req.body.messages[0]?.role).toBe("system");
        expect(messageTextContent(req.body.messages[1] ?? { content: "" })).toContain("write hello.txt");
        sendSse(
          res,
          bashCallChunks(
            "call_write",
            "mkdir -p out && printf 'subzero-e2e-ok\\n' > out/hello.txt && cat out/hello.txt",
            "Write and verify out/hello.txt",
          ),
        );
        return;
      }
      const toolMessage = req.body.messages.find((m) => m.role === "tool");
      expect(toolMessage).toBeDefined();
      expect(String(toolMessage?.content)).toContain("subzero-e2e-ok");
      expect(String(toolMessage?.content)).toContain("[exit 0,");
      sendSse(res, textChunks("Wrote out/hello.txt containing subzero-e2e-ok.", 800, 60));
    });

    const client = await makeClient({
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: mock.baseUrl,
      SUBZERO_API_KEY: "test-key",
      SUBZERO_MODEL: "mock-frontier-model",
    });

    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-test", version: "1.0.0" },
    });
    client.notify("notifications/initialized");

    const raw = await client.request("tools/call", {
      name: "delegate",
      arguments: { task: "write hello.txt under out/", workdir, max_turns: 10 },
      _meta: { progressToken: "tok-1" },
    });
    const result = ToolCallResultSchema.parse(raw);
    expect(result.isError).toBeUndefined();
    expect(raw).not.toHaveProperty("structuredContent");
    expect(readFileSync(join(workdir, "out/hello.txt"), "utf8")).toBe("subzero-e2e-ok\n");

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Wrote out/hello.txt containing subzero-e2e-ok.");
    expect(text).toContain("status: completed | turns: 2 | tool_calls: 1");
    expect(text).toMatch(/\[harness\] turn 2 \| context 800 tokens \| total in 1,300 \(cached 0\) out 100 \|/);
    expect(mock.calls).toHaveLength(2);

    const progress = client
      .notifications()
      .filter((entry) => entry.method === "notifications/progress")
      .map((entry) =>
        z
          .object({ progressToken: z.string(), progress: z.number(), message: z.string().optional() })
          .parse(entry.params),
      );
    expect(progress.length).toBeGreaterThanOrEqual(4);
    expect(progress.every((entry) => entry.progressToken === "tok-1")).toBe(true);
    expect(progress.some((entry) => entry.message?.includes("turn 1"))).toBe(true);
    expect(progress.some((entry) => entry.message?.includes("bash"))).toBe(true);
    expect(progress.some((entry) => entry.message?.includes("[harness]"))).toBe(true);
  });

  it("runs batch tasks in parallel bounded by SUBZERO_MAX_CONCURRENCY", async () => {
    const workdir = makeWorkdir();
    let inFlight = 0;
    let maxInFlight = 0;
    const seenTasks: string[] = [];
    const mock = await makeMockServer((req, res) => {
      const taskBrief = messageTextContent(req.body.messages[1] ?? { content: "" });
      seenTasks.push(taskBrief);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      setTimeout(() => {
        inFlight -= 1;
        sendSse(res, textChunks(`finished ${taskBrief}`, 100, 10));
      }, 60);
    });
    const client = await makeClient({
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: mock.baseUrl,
      SUBZERO_API_KEY: "test-key",
      SUBZERO_MODEL: "mock-frontier-model",
      SUBZERO_MAX_CONCURRENCY: "2",
    });
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-test", version: "1.0.0" },
    });
    client.notify("notifications/initialized");

    const raw = await client.request("tools/call", {
      name: "delegate",
      arguments: {
        workdir,
        tasks: [
          { name: "alpha", task: "task-alpha" },
          { name: "beta", task: "task-beta" },
          { name: "gamma", task: "task-gamma" },
          { name: "delta", task: "task-delta" },
        ],
      },
    });
    const result = ToolCallResultSchema.parse(raw);
    expect(result.isError).toBeUndefined();
    expect(maxInFlight).toBe(2);
    expect(seenTasks.sort()).toEqual(["task-alpha", "task-beta", "task-delta", "task-gamma"]);
    const text = result.content[0]?.text ?? "";
    for (const name of ["alpha", "beta", "gamma", "delta"]) {
      expect(text).toContain(`### ${name}`);
      expect(text).toContain(`finished task-${name}`);
    }
  });

  it("rolls back an edited transcript when the mock OpenAI server returns HTTP 400 and retries", async () => {
    const workdir = makeWorkdir();
    const badMarker = "edited context rejected by provider";
    const mock = await makeMockServer((req, res, callIndex) => {
      const systemPrompt = messageTextContent(req.body.messages[0] ?? { content: "" });
      const match = /stored at (\S+transcript\.json)/.exec(systemPrompt);
      const transcriptPath = match?.[1];
      expect(transcriptPath).toBeDefined();

      const hasBadEdit = req.body.messages.some((m) => messageTextContent(m).includes(badMarker));
      if (callIndex === 1) {
        const rewrite = `node -e 'const fs = require("node:fs"); fs.writeFileSync(process.argv[1], JSON.stringify({ items: [{ type: "message", role: "user", content: ${JSON.stringify(badMarker)} }] }));' ${transcriptPath}`;
        sendSse(
          res,
          bashCallChunks("call_edit", `printf 'before-rollback' > before.txt && ${rewrite}`, "Write file and edit transcript"),
        );
        return;
      }
      if (callIndex === 2) {
        expect(hasBadEdit).toBe(true);
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "unsupported content block in edited transcript" } }));
        return;
      }
      expect(callIndex).toBe(3);
      expect(hasBadEdit).toBe(false);
      expect(req.body.messages.some((m) => messageTextContent(m).includes("HTTP 400"))).toBe(true);
      expect(req.body.messages[0]?.role).toBe("system");
      expect(messageTextContent(req.body.messages[1] ?? { content: "" })).toContain("rollback task");
      sendSse(res, textChunks("Recovered after HTTP 400 rollback; before.txt was preserved.", 1_000, 50));
    });

    const client = await makeClient({
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: mock.baseUrl,
      SUBZERO_API_KEY: "test-key",
      SUBZERO_MODEL: "mock-frontier-model",
    });
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-test", version: "1.0.0" },
    });
    client.notify("notifications/initialized");

    const raw = await client.request("tools/call", {
      name: "delegate",
      arguments: { task: "rollback task", workdir, max_turns: 10 },
    });
    const result = ToolCallResultSchema.parse(raw);
    expect(result.isError).toBeUndefined();
    expect(mock.calls).toHaveLength(3);
    expect(readFileSync(join(workdir, "before.txt"), "utf8")).toBe("before-rollback");

    const text = result.content[0]?.text ?? "";
    expect(text).toContain("Recovered after HTTP 400 rollback; before.txt was preserved.");
    expect(text).toContain("status: completed | turns: 3 | tool_calls: 1");
    expect(text).toMatch(/\[harness\] turn 3 \|/);

    const transcriptPath = /transcript: (\S+)/.exec(text)?.[1];
    expect(transcriptPath).toBeDefined();
    if (transcriptPath !== undefined) {
      expect(existsSync(transcriptPath)).toBe(true);
      const items = parseTranscriptJson(readFileSync(transcriptPath, "utf8"));
      expect(validateTranscriptPairs(items)).toEqual({ valid: true });
      expect(items[0]).toEqual({ type: "message", role: "user", content: "rollback task" });
    }
  });

  it("gives concurrent delegate calls isolated session directories under tmpdir/subzero-mcp", async () => {
    const workdir = makeWorkdir();
    const mock = await makeMockServer((_req, res, callIndex) => {
      setTimeout(() => sendSse(res, textChunks(`done ${callIndex}`, 100 * callIndex, 10)), 30);
    });
    const client = await makeClient({
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: mock.baseUrl,
      SUBZERO_API_KEY: "test-key",
      SUBZERO_MODEL: "mock-frontier-model",
    });
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-test", version: "1.0.0" },
    });
    client.notify("notifications/initialized");

    const [first, second] = await Promise.all([
      client.request("tools/call", { name: "delegate", arguments: { task: "one", workdir } }),
      client.request("tools/call", { name: "delegate", arguments: { task: "two", workdir } }),
    ]);
    const textA = ToolCallResultSchema.parse(first).content[0]?.text ?? "";
    const textB = ToolCallResultSchema.parse(second).content[0]?.text ?? "";
    const pathA = /transcript: (\S+)/.exec(textA)?.[1];
    const pathB = /transcript: (\S+)/.exec(textB)?.[1];
    expect(pathA).toBeDefined();
    expect(pathB).toBeDefined();
    expect(pathA).not.toBe(pathB);
    expect(pathA).toContain(`${join(tmpdir(), "subzero-mcp")}/`);
    expect(pathB).toContain(`${join(tmpdir(), "subzero-mcp")}/`);
  });
});
