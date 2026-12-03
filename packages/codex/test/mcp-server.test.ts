import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { parseTranscriptJson, validateTranscriptPairs } from "@subzero/core";
import {
  McpStdioClient,
  ensureServerBuilt,
  extractRpcText,
  findCodexBinary,
  makeTempDir,
  openAiChatBashReply,
  openAiBashReply,
  openAiTextReply,
  removeTempDir,
  startMockHttpServer,
} from "./helpers.js";

const codexBin = findCodexBinary();
const describeWithCodex = codexBin !== undefined && process.platform !== "win32" ? describe : describe.skip;

describe("Subzero MCP stdio server", () => {
  const tempDirs: string[] = [];
  const clients: McpStdioClient[] = [];

  beforeAll(() => {
    ensureServerBuilt();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      await client.close();
    }
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  const makeClient = (env: Record<string, string>): McpStdioClient => {
    const workdir = makeTempDir("subzero-mcp-work-");
    tempDirs.push(workdir);
    const client = new McpStdioClient({
      cwd: workdir,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? workdir,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        ...env,
      },
    });
    clients.push(client);
    return client;
  };

  it("accepts server/discover fallback, initializes, and lists delegate", async () => {
    const client = makeClient({ SUBZERO_MODEL: "gpt-5.1" });
    const discover = await client.request("server/discover", {
      _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
    });
    expect(discover).toEqual({});

    const init = await client.initialize();
    expect(init).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "subzero", version: "0.1.0" },
    });

    const list = await client.request("tools/list");
    const tools = z
      .object({
        tools: z.array(
          z.object({
            name: z.literal("delegate"),
            description: z.string(),
            inputSchema: z.object({
              required: z.array(z.literal("task")),
              properties: z.object({ workdir: z.object({ description: z.string() }) }),
            }),
          }),
        ),
      })
      .parse(list);
    expect(tools.tools).toHaveLength(1);
    expect(tools.tools[0]?.description).toContain("workdir");
    expect(tools.tools[0]?.inputSchema.properties.workdir.description).toMatch(/absolute path/i);
  });

  it("rejects invalid delegate arguments as a tool error without dropping the connection", async () => {
    const client = makeClient({ SUBZERO_MODEL: "gpt-5.1" });
    await client.initialize();
    const result = await client.request("tools/call", { name: "delegate", arguments: { task: "   " } });
    expect(result.isError).toBe(true);
    expect(extractRpcText(result)).toContain("Invalid arguments for tool delegate");
    expect(await client.request("ping")).toEqual({});
  });

  it("refuses to run in a Codex plugin cache directory when workdir is omitted", async () => {
    const root = makeTempDir("subzero-codex-cache-");
    tempDirs.push(root);
    const pluginCache = join(root, "codex-home", "plugins", "cache", "mkt", "subzero", "0.1.0");
    mkdirSync(pluginCache, { recursive: true });
    const mock = await startMockHttpServer(() => openAiTextReply("should not run"));
    try {
      const client = new McpStdioClient({
        cwd: pluginCache,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: root,
          SUBZERO_MODEL: "gpt-5.1",
          OPENAI_API_KEY: "sk-test",
          OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
        },
      });
      clients.push(client);
      await client.initialize();

      const result = await client.request("tools/call", {
        name: "delegate",
        arguments: { task: "Do work without workdir." },
      });
      expect(result.isError).toBe(true);
      expect(extractRpcText(result)).toMatch(/workdir/i);
      expect(extractRpcText(result)).toContain("SUBZERO_WORKDIR");
      expect(mock.requests).toHaveLength(0);
    } finally {
      await mock.close();
    }
  });

  it("rejects a delegate workdir outside the session workspace before running any bash", async () => {
    const root = makeTempDir("subzero-codex-escape-");
    tempDirs.push(root);
    const project = join(root, "project");
    mkdirSync(project);
    const mock = await startMockHttpServer(() => openAiTextReply("should not run"));
    try {
      const client = new McpStdioClient({
        cwd: project,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: root,
          SUBZERO_MODEL: "gpt-5.1",
          OPENAI_API_KEY: "sk-test",
          OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
        },
      });
      clients.push(client);
      await client.initialize();

      const result = await client.request("tools/call", {
        name: "delegate",
        arguments: { task: "Write to parent.", workdir: root },
      });
      expect(result.isError).toBe(true);
      expect(extractRpcText(result)).toContain("outside the allowed workspace");
      expect(mock.requests).toHaveLength(0);
    } finally {
      await mock.close();
    }
  });

  describeWithCodex("with real codex sandbox", () => {
    it("routes wire_api=chat providers to chat/completions, scrubs secrets, and enforces max_cost_usd via SUBZERO_PRICE_*", async () => {
      expect(codexBin).toBeDefined();
      const root = makeTempDir("subzero-codex-chat-");
      tempDirs.push(root);
      const codexHome = join(root, "codex-home");
      const workdir = join(root, "project");
      mkdirSync(codexHome, { recursive: true });
      mkdirSync(workdir);

      const mock = await startMockHttpServer((req, index) => {
        expect(req.url).toBe("/v1/chat/completions");
        expect(req.headers.authorization).toBe("Bearer sk-custom-auth");
        expect(req.body.model).toBe("deepseek-reasoner");
        if (index === 0) {
          return openAiChatBashReply("chat1", 'echo "DB=${DATABASE_URL:-unset} AUTH=${CUSTOM_LLM_AUTH:-unset}"', {
            usage: { prompt_tokens: 200, completion_tokens: 50 },
          });
        }
        return openAiTextReply("unreachable");
      });

      writeFileSync(
        join(codexHome, "config.toml"),
        [
          'model = "deepseek-reasoner"',
          'model_provider = "deepseek"',
          "",
          "[model_providers.deepseek]",
          'name = "DeepSeek"',
          `base_url = "${mock.baseUrl}/v1"`,
          'env_key = "CUSTOM_LLM_AUTH"',
          'wire_api = "chat"',
          "",
        ].join("\n"),
      );

      try {
        const client = new McpStdioClient({
          cwd: workdir,
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: root,
            TMPDIR: process.env.TMPDIR ?? "/tmp",
            CODEX_HOME: codexHome,
            SUBZERO_CODEX_BIN: codexBin ?? "",
            CUSTOM_LLM_AUTH: "sk-custom-auth",
            DATABASE_URL: "postgres://user:secret@localhost/prod",
            SUBZERO_PRICE_INPUT: "50",
            SUBZERO_PRICE_CACHED_INPUT: "5",
            SUBZERO_PRICE_OUTPUT: "30",
          },
        });
        clients.push(client);
        await client.initialize();

        const result = await client.request("tools/call", {
          name: "delegate",
          arguments: { task: "Probe env then stop at budget.", max_turns: 5, max_cost_usd: 0.01 },
        });

        expect(mock.requests).toHaveLength(1);
        expect(result.isError).toBeUndefined();
        const text = extractRpcText(result);
        expect(text).toContain("Subzero stopped at max_cost_usd");
        expect(text).toContain("$0.01");
        const transcriptMatch = /transcript: (.+\/transcript\.json)/.exec(text);
        const transcript = parseTranscriptJson(readFileSync(transcriptMatch?.[1] ?? "", "utf8"));
        const toolOutput = transcript
          .filter((item) => item.type === "tool_result")
          .map((item) => item.output)
          .join("\n");
        expect(toolOutput).toContain("DB=unset AUTH=unset");
      } finally {
        await mock.close();
      }
    }, 30_000);

    it("executes bash inside codex sandbox, kills on timeout_s, and returns a final meter line", async () => {
      expect(codexBin).toBeDefined();
      const sandboxProbe = [
        "echo sandbox-ok > hello.txt",
        'if [ "$CODEX_SANDBOX" = "seatbelt" ]; then echo SEATBELT_ACTIVE; fi',
        'if mkdir "$HOME/.subzero-codex-probe-$$" 2>/dev/null; then echo OUTSIDE_WRITE_ALLOWED; rmdir "$HOME/.subzero-codex-probe-$$"; else echo OUTSIDE_WRITE_DENIED; fi',
      ].join("; ");

      const mock = await startMockHttpServer((req, index) => {
        if (index === 0) {
          expect(req.url).toBe("/v1/responses");
          expect(req.headers.authorization).toBe("Bearer sk-test");
          expect(req.body.model).toBe("gpt-5.1");
          return openAiBashReply("c1", sandboxProbe, {
            usage: { input_tokens: 150, output_tokens: 30, input_tokens_details: { cached_tokens: 25 } },
          });
        }
        if (index === 1) {
          return openAiBashReply("c2", "sleep 5 && echo should-not-print", {
            timeoutS: 1,
            usage: { input_tokens: 300, output_tokens: 40 },
          });
        }
        return openAiTextReply("Created hello.txt inside the Codex sandbox; timeout kill verified.", {
          input_tokens: 420,
          output_tokens: 25,
        });
      });

      const workdir = makeTempDir("subzero-codex-work-");
      tempDirs.push(workdir);
      try {
        const client = new McpStdioClient({
          cwd: workdir,
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: process.env.HOME ?? workdir,
            TMPDIR: process.env.TMPDIR ?? "/tmp",
            SUBZERO_CODEX_BIN: codexBin ?? "",
            SUBZERO_MODEL: "gpt-5.1",
            OPENAI_API_KEY: "sk-test",
            OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
          },
        });
        clients.push(client);
        await client.initialize();
        const startedAt = performance.now();
        const result = await client.request("tools/call", {
          name: "delegate",
          arguments: { task: "Write hello.txt and verify timeout handling.", max_turns: 6 },
        });
        const elapsedMs = performance.now() - startedAt;

        expect(mock.requests).toHaveLength(3);
        expect(elapsedMs).toBeLessThan(4_500);
        expect(result.isError).toBeUndefined();
        expect("structuredContent" in result).toBe(false);

        const secondInput = z
          .array(z.record(z.string(), z.unknown()))
          .parse(mock.requests[1]?.body.input)
          .filter((item) => item.type === "function_call_output")
          .map((item) => String(item.output))
          .join("\n");
        expect(secondInput).toContain("OUTSIDE_WRITE_DENIED");
        expect(secondInput).not.toContain("OUTSIDE_WRITE_ALLOWED");
        if (process.platform === "darwin") {
          expect(secondInput).toContain("SEATBELT_ACTIVE");
        }
        expect(JSON.stringify(mock.requests[2]?.body.input)).toContain("[killed after 1s timeout]");

        const text = extractRpcText(result);
        expect(text).toContain("Subzero completed");
        expect(text).toContain("Created hello.txt inside the Codex sandbox; timeout kill verified.");
        expect(text).toMatch(/\[harness\] turn 3 \| context 420 tokens \| total in 870 \(cached 25\) out 95 \|/);

        const instructions = String(mock.requests[2]?.body.instructions ?? "");
        expect(instructions).toContain(join(tmpdir(), "subzero-codex"));
        expect(existsSync(join(workdir, ".subzero"))).toBe(false);
        const transcriptMatch = /transcript: (.+\/transcript\.json)/.exec(text);
        expect(transcriptMatch?.[1]).toBeDefined();
        const transcript = parseTranscriptJson(readFileSync(transcriptMatch?.[1] ?? "", "utf8"));
        expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
        const savedOutput = readFileSync(join(transcriptMatch?.[1] ?? "", "..", "log", "outputs", "t001_c1.txt"), "utf8");
        expect(savedOutput).toContain("OUTSIDE_WRITE_DENIED");
      } finally {
        await mock.close();
      }
    }, 30_000);

    it("rolls back to the last accepted transcript when the Responses API returns HTTP 400", async () => {
      expect(codexBin).toBeDefined();
      const mock = await startMockHttpServer((req, index) => {
        if (index === 0) {
          const match = /(\/[^\s"]+\/transcript\.json)/.exec(String(req.body.instructions ?? ""));
          const transcriptPath = match?.[1];
          if (transcriptPath === undefined) {
            throw new Error("system prompt did not include transcript.json path");
          }
          const editCommand = `cat > "${transcriptPath}" <<'EOF'\n{"items":[{"type":"message","role":"user","content":"edited context rejected by provider"}]}\nEOF`;
          return openAiBashReply("edit1", editCommand);
        }
        if (index === 1) {
          const input = JSON.stringify(req.body.input);
          expect(input).toContain("edited context rejected by provider");
          return {
            status: 400,
            body: { error: { message: "unsupported content block in edited transcript", type: "invalid_request_error" } },
          };
        }
        const retryInput = JSON.stringify(req.body.input);
        expect(retryInput).not.toContain('"edited context rejected by provider"');
        expect(retryInput).toContain("HTTP 400");
        return openAiTextReply("Recovered after HTTP 400 transcript rollback.", { input_tokens: 260, output_tokens: 18 });
      });

      try {
        const client = makeClient({
          SUBZERO_CODEX_BIN: codexBin ?? "",
          SUBZERO_MODEL: "gpt-5.1",
          OPENAI_API_KEY: "sk-test",
          OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
        });
        await client.initialize();
        const result = await client.request("tools/call", {
          name: "delegate",
          arguments: { task: "Edit your transcript then finish.", max_turns: 6 },
        });

        expect(mock.requests).toHaveLength(3);
        expect(result.isError).toBeUndefined();
        const text = extractRpcText(result);
        expect(text).toContain("Subzero completed");
        expect(text).toContain("Recovered after HTTP 400 transcript rollback.");
        expect(text).toContain("[harness] turn 3");
        expect(text).toContain("context edits 1");
      } finally {
        await mock.close();
      }
    }, 30_000);

    it("aborts an in-flight sandboxed command on notifications/cancelled and stays responsive", async () => {
      expect(codexBin).toBeDefined();
      const workdir = makeTempDir("subzero-cancel-work-");
      tempDirs.push(workdir);
      const markerPath = join(workdir, "too-late.txt");
      const mock = await startMockHttpServer((_req, index) =>
        index === 0
          ? openAiBashReply("slow1", `sleep 3 && echo too-late > "${markerPath}"`, { timeoutS: 30 })
          : openAiTextReply("should not reach second turn"),
      );

      try {
        const client = makeClient({
          SUBZERO_CODEX_BIN: codexBin ?? "",
          SUBZERO_MODEL: "gpt-5.1",
          OPENAI_API_KEY: "sk-test",
          OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
        });
        await client.initialize();
        const startedAt = performance.now();
        void client
          .request(
            "tools/call",
            {
              name: "delegate",
              arguments: { task: "Run a slow command.", max_turns: 4 },
            },
            42,
          )
          .catch(() => undefined);

        await new Promise((resolve) => setTimeout(resolve, 600));
        client.notify("notifications/cancelled", { requestId: 42, reason: "user cancelled" });
        await new Promise((resolve) => setTimeout(resolve, 1_000));

        const pingMs = performance.now() - startedAt;
        expect(await client.request("ping")).toEqual({});
        expect(pingMs).toBeLessThan(3_000);

        await new Promise((resolve) => setTimeout(resolve, 2_500));
        expect(existsSync(markerPath)).toBe(false);
        expect(mock.requests).toHaveLength(1);
      } finally {
        await mock.close();
      }
    }, 20_000);
  });
});
