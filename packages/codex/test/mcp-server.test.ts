import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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
  packageRoot,
  serverEntryPath,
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
    const codexHome = makeTempDir("subzero-codex-home-");
    tempDirs.push(codexHome);
    const client = new McpStdioClient({
      cwd: workdir,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? workdir,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        CODEX_HOME: codexHome,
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
              required: z.array(z.string()).optional(),
              properties: z.object({
                workdir: z.object({ description: z.string() }),
                task: z.object({ type: z.literal("string") }),
                tasks: z.object({ type: z.literal("array"), minItems: z.literal(1), maxItems: z.literal(8) }),
                isolation: z.object({ enum: z.tuple([z.literal("shared"), z.literal("worktree")]) }),
                max_duration_s: z.object({ type: z.literal("integer"), minimum: z.literal(1), maximum: z.literal(86_400) }),
              }),
            }),
          }),
        ),
      })
      .parse(list);
    expect(tools.tools).toHaveLength(1);
    expect(tools.tools[0]?.inputSchema.required ?? []).toEqual([]);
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

    for (const args of [{}, { task: "one", tasks: [{ task: "two" }] }]) {
      const bad = await client.request("tools/call", { name: "delegate", arguments: args });
      expect(bad.isError).toBe(true);
      expect(extractRpcText(bad)).toContain("Invalid arguments for tool delegate");
    }
  });

  it("stops at max_duration_s with the max_duration_s headline and non-error status", async () => {
    const mock = await startMockHttpServer(() =>
      openAiChatBashReply("slow", "sleep 1.2", { timeoutS: 5 }),
    );
    const fileConfigDir = makeTempDir("subzero-codex-duration-");
    tempDirs.push(fileConfigDir);
    writeFileSync(
      join(fileConfigDir, "config.toml"),
      [
        'model = "test-model"',
        'model_provider = "mock"',
        "[model_providers.mock]",
        `base_url = "${mock.baseUrl}/v1"`,
        'wire_api = "chat"',
      ].join("\n"),
    );
    try {
      const client = makeClient({
        CODEX_HOME: fileConfigDir,
        SUBZERO_CODEX_BIN: codexBin ?? "/bin/echo",
      });
      await client.initialize();
      const result = await client.request("tools/call", {
        name: "delegate",
        arguments: { task: "Run until duration cap.", max_duration_s: 1 },
      });
      expect(result.isError).toBeUndefined();
      const text = extractRpcText(result);
      expect(text).toContain("Subzero stopped at max_duration_s");
      expect(text).toContain("max_duration_s=1 reached");
    } finally {
      await mock.close();
    }
  }, 15_000);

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
    it("runs isolation worktree inside the codex sandbox and preserves changes.patch", async () => {
      expect(codexBin).toBeDefined();
      const root = makeTempDir("subzero-codex-worktree-");
      tempDirs.push(root);
      const repo = join(root, "repo");
      mkdirSync(repo);
      execFileSync("git", ["init", "-q"], { cwd: repo });
      execFileSync("git", ["config", "user.email", "test@subzero.local"], { cwd: repo });
      execFileSync("git", ["config", "user.name", "Subzero Test"], { cwd: repo });
      writeFileSync(join(repo, "hello.txt"), "original\n");
      execFileSync("git", ["add", "hello.txt"], { cwd: repo });
      execFileSync("git", ["commit", "-qm", "init"], { cwd: repo });

      const mock = await startMockHttpServer((_req, index) =>
        index === 0
          ? openAiBashReply("wt1", "printf 'worktree-edit\\n' > hello.txt && pwd")
          : openAiTextReply("Edited hello.txt in the isolated worktree."),
      );

      try {
        const client = new McpStdioClient({
          cwd: repo,
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: process.env.HOME ?? repo,
            TMPDIR: process.env.TMPDIR ?? "/tmp",
            SUBZERO_CODEX_BIN: codexBin ?? "",
            SUBZERO_MODEL: "gpt-5.1",
            OPENAI_API_KEY: "sk-test",
            OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
          },
        });
        clients.push(client);
        await client.initialize();
        const result = await client.request("tools/call", {
          name: "delegate",
          arguments: { task: "Edit hello.txt in a worktree.", workdir: repo, isolation: "worktree", max_turns: 4 },
        });
        expect(result.isError).toBeUndefined();
        const text = extractRpcText(result);
        expect(text).toContain("worktree_changed_files: hello.txt");
        expect(text).toContain("patch: ");
        expect(text).toContain("worktree: ");
        expect(readFileSync(join(repo, "hello.txt"), "utf8")).toBe("original\n");

        const worktreeMatch = /worktree: (\S+)/.exec(text)?.[1];
        const patchMatch = /patch: (\S+)/.exec(text)?.[1];
        expect(worktreeMatch).toBeDefined();
        expect(patchMatch).toBeDefined();
        if (worktreeMatch !== undefined && patchMatch !== undefined) {
          const secondInput = JSON.stringify(mock.requests[1]?.body.input ?? []);
          expect(secondInput).toContain("worktree-edit");
          expect(secondInput).toContain(worktreeMatch);
          expect(existsSync(worktreeMatch)).toBe(true);
          execFileSync("git", ["apply", "--check", patchMatch], { cwd: repo });
          execFileSync("git", ["worktree", "remove", "--force", realpathSync(worktreeMatch)], { cwd: repo });
          execFileSync("git", ["worktree", "prune"], { cwd: repo });
        }
      } finally {
        await mock.close();
      }
    }, 30_000);

    it("isolates concurrent plugin MCP servers spawned by distinct Codex parent processes under one CODEX_HOME", async () => {
      const root = makeTempDir("subzero-codex-concurrent-");
      tempDirs.push(root);
      const codexHome = join(root, "codex-home");
      const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
      const repoA = join(root, "repo-a");
      const repoB = join(root, "repo-b");
      mkdirSync(pluginCache, { recursive: true });
      mkdirSync(repoA);
      mkdirSync(repoB);
      writeFileSync(join(repoA, "which-repo.txt"), "repo-a\n");
      writeFileSync(join(repoB, "which-repo.txt"), "repo-b\n");

      const hostScript = [
        'const [entry, hook, sessionId, projectDir] = process.argv.slice(1);',
        'const { spawnSync, spawn } = require("node:child_process");',
        'const hookRun = spawnSync(process.execPath, [hook], {',
        '  input: JSON.stringify({ session_id: sessionId, cwd: projectDir }),',
        '  env: process.env,',
        '  encoding: "utf8",',
        '});',
        'if (hookRun.status !== 0) {',
        '  process.stderr.write(hookRun.stderr || "hook failed");',
        '  process.exit(1);',
        '}',
        'const server = spawn(process.execPath, [entry], {',
        '  cwd: process.cwd(),',
        '  env: process.env,',
        '  stdio: ["pipe", "pipe", "inherit"],',
        '});',
        'process.stdin.pipe(server.stdin);',
        'server.stdout.pipe(process.stdout);',
        'server.on("exit", (code) => process.exit(code ?? 0));',
      ].join("\n");
      const hookPath = join(packageRoot, "hooks", "session-start.mjs");

      const spawnSessionClient = (sessionId: string, repo: string): McpStdioClient => {
        const client = new McpStdioClient({
          cwd: pluginCache,
          args: ["-e", hostScript, serverEntryPath, hookPath, sessionId, repo],
          env: {
            PATH: process.env.PATH ?? "/usr/bin:/bin",
            HOME: root,
            TMPDIR: process.env.TMPDIR ?? "/tmp",
            CODEX_HOME: codexHome,
            SUBZERO_CODEX_BIN: codexBin ?? "",
            SUBZERO_MODEL: "gpt-5.1",
            OPENAI_API_KEY: "sk-test",
            OPENAI_BASE_URL: `${mock.baseUrl}/v1`,
          },
        });
        clients.push(client);
        return client;
      };

      const mock = await startMockHttpServer((req, index) => {
        const input = z.array(z.unknown()).parse(req.body.input ?? []);
        const hasToolOutput = input.some(
          (item) => typeof item === "object" && item !== null && "type" in item && item.type === "function_call_output",
        );
        return hasToolOutput
          ? openAiTextReply("Probe complete.")
          : openAiBashReply(`probe_${index}`, "pwd && cat which-repo.txt");
      });

      try {
        const clientA = spawnSessionClient("session-A", repoA);
        const clientB = spawnSessionClient("session-B", repoB);
        await Promise.all([clientA.initialize(), clientB.initialize()]);

        const [implicitA, implicitB, explicitA, crossA] = await Promise.all([
          clientA.request("tools/call", {
            name: "delegate",
            arguments: { task: "Probe A without workdir.", max_turns: 2 },
          }),
          clientB.request("tools/call", {
            name: "delegate",
            arguments: { task: "Probe B without workdir.", max_turns: 2 },
          }),
          clientA.request("tools/call", {
            name: "delegate",
            arguments: { task: "Probe A with explicit workdir.", workdir: repoA, max_turns: 2 },
          }),
          clientA.request("tools/call", {
            name: "delegate",
            arguments: { task: "Cross into B.", workdir: repoB, max_turns: 2 },
          }),
        ]);

        expect(implicitA.isError).toBeUndefined();
        expect(implicitB.isError).toBeUndefined();
        expect(explicitA.isError).toBeUndefined();
        expect(crossA.isError).toBe(true);
        expect(extractRpcText(crossA)).toContain("outside the allowed workspace");

        const transcriptWorkdirs = await Promise.all(
          [implicitA, implicitB, explicitA].map(async (result) => {
            const text = extractRpcText(result);
            const match = /transcript: (.+\/transcript\.json)/.exec(text);
            const transcript = parseTranscriptJson(
              readFileSync(match?.[1] ?? "", "utf8"),
            );
            return transcript
              .filter((item) => item.type === "tool_result")
              .map((item) => item.output)
              .join("\n");
          }),
        );
        expect(transcriptWorkdirs[0]).toContain("repo-a");
        expect(transcriptWorkdirs[0]).not.toContain("repo-b");
        expect(transcriptWorkdirs[1]).toContain("repo-b");
        expect(transcriptWorkdirs[1]).not.toContain("repo-a");
        expect(transcriptWorkdirs[2]).toContain("repo-a");
        expect(mock.requests).toHaveLength(6);
      } finally {
        await mock.close();
      }
    }, 30_000);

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
