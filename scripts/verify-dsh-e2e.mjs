import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dshBundleDir = join(repoRoot, "packages", "dsh");

function sseChunk(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function writeStreamResponse(res, { content, toolCalls, promptTokens = 120 }) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  if (content) {
    res.write(
      sseChunk({
        id: "chatcmpl-e2e",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-6-astra",
        choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
      }),
    );
  }
  for (const [index, call] of (toolCalls ?? []).entries()) {
    res.write(
      sseChunk({
        id: "chatcmpl-e2e",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-6-astra",
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index,
                  id: call.id,
                  type: "function",
                  function: { name: call.name, arguments: call.arguments },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      }),
    );
  }
  res.write(
    sseChunk({
      id: "chatcmpl-e2e",
      object: "chat.completion.chunk",
      created: 1,
      model: "gpt-6-astra",
      choices: [{ index: 0, delta: {}, finish_reason: toolCalls?.length ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: promptTokens, completion_tokens: 25, total_tokens: promptTokens + 25 },
    }),
  );
  res.write("data: [DONE]\n\n");
  res.end();
}

function createMockLlmServer(observations) {
  return createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (req.method === "GET" && req.url?.endsWith("/models")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "gpt-6-astra", object: "model" }] }));
        return;
      }
      if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const parsed = JSON.parse(body);
      const systemMessages = parsed.messages.filter((m) => m.role === "system");
      const systemText = systemMessages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n");
      const toolNames = (parsed.tools ?? []).map((t) => t.function?.name);
      const toolMessages = parsed.messages.filter((m) => m.role === "tool");

      if (systemText.includes("You are a coding subagent inside a minimal harness")) {
        observations.childCalls += 1;
        observations.childSystemPrompt = systemText;
        observations.childTools = toolNames;
        if (toolNames.length !== 1 || toolNames[0] !== "bash") {
          res.writeHead(500);
          res.end(`expected only bash tool in child, got ${JSON.stringify(toolNames)}`);
          return;
        }
        if (toolMessages.length === 0) {
          writeStreamResponse(res, {
            toolCalls: [
              {
                id: "call_child_bash_1",
                name: "bash",
                arguments: JSON.stringify({
                  command: "printf 'subzero-ok' > hello.txt",
                  timeout_s: 30,
                  description: "Write hello.txt",
                }),
              },
            ],
          });
          return;
        }
        const lastToolOutput = toolMessages.at(-1).content;
        observations.childToolOutput = lastToolOutput;
        const meterMessage = parsed.messages.filter((m) => m.role === "user").at(-1)?.content ?? "";
        observations.childMeter = meterMessage;
        writeStreamResponse(res, {
          content: `Produced hello.txt in ${observations.workdir}.`,
        });
        return;
      }

      if (toolNames.includes("subagent_freehand")) {
        observations.parentCalls += 1;
        observations.parentTools = toolNames;
        if (toolMessages.length === 0) {
          writeStreamResponse(res, {
            toolCalls: [
              {
                id: "call_parent_delegate_1",
                name: "subagent_freehand",
                arguments: JSON.stringify({
                  description: "Write hello.txt via Subzero",
                  prompt: `Create a file named hello.txt in ${observations.workdir} containing exactly subzero-ok, then state what was produced and where.`,
                }),
              },
            ],
          });
          return;
        }
        const delegateOutput = toolMessages.at(-1).content;
        observations.parentReceivedDelegateOutput = delegateOutput;
        writeStreamResponse(res, {
          content: `PARENT_DONE: ${delegateOutput.slice(0, 200)}`,
        });
        return;
      }

      writeStreamResponse(res, { content: "No-op response" });
    });
  });
}

async function main() {
  if (!existsSync(join(dshBundleDir, "dist", "index.js"))) {
    throw new Error("packages/dsh/dist/index.js is missing; run pnpm -r build first");
  }

  const rootTmp = mkdtempSync(join(tmpdir(), "subzero-dsh-e2e-"));
  const dshHome = join(rootTmp, "dsh-home");
  const workdir = join(rootTmp, "workdir");
  const profileNodeModules = join(dshHome, "profiles", "headless", "node_modules", "@subzero");
  mkdirSync(profileNodeModules, { recursive: true });
  mkdirSync(workdir, { recursive: true });
  symlinkSync(dshBundleDir, join(profileNodeModules, "dsh"), "dir");

  const observations = {
    workdir,
    parentCalls: 0,
    childCalls: 0,
    parentTools: [],
    childTools: [],
    childSystemPrompt: "",
    childToolOutput: "",
    childMeter: "",
    parentReceivedDelegateOutput: "",
  };
  const server = createMockLlmServer(observations);
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  const baseURL = `http://127.0.0.1:${address.port}/v1`;

  const patchPath = join(rootTmp, "e2e.patch.yml");
  writeFileSync(
    patchPath,
    [
      "- id: llm-pi-ai",
      "  name: '@deepseek-ai/dsh-llm-pi-ai'",
      "  config:",
      "    providers:",
      "      subzero-e2e:",
      "        displayName: Subzero E2E",
      "        apiKeyEnv: SUBZERO_E2E_DUMMY_KEY",
      "        api: openai-completions",
      `        baseURL: ${baseURL}`,
      "        models:",
      "          - id: gpt-6-astra",
      "            name: Mock GPT-6 Astra",
      "            contextWindow: 128000",
      "            maxTokens: 8192",
      "            input: [text, image]",
      "- id: agent-default-model",
      "  config:",
      "    provider: subzero-e2e",
      "    model: gpt-6-astra",
      "- id: llm-deepseek",
      "  disabled: true",
      "- id: llm-deepseek-account",
      "  disabled: true",
      "- id: session-title-llm",
      "  disabled: true",
      "- insert:",
      "    - id: subzero",
      "      name: '@subzero/dsh'",
      "      config: {}",
      "    - id: tool-subagent-subzero",
      "      name: '@deepseek-ai/dsh-tool-subagent'",
      "      config:",
      "        provider: subzero",
      "        toolName: subagent_freehand",
      "        maxDepth: provider-managed",
      "        modelSelection: true",
      "",
    ].join("\n"),
  );

  let stdout = "";
  let stderr = "";
  try {
    const exitCode = await new Promise((resolveExit, rejectExit) => {
      const child = spawn(
        "dsh",
        [
          "--profile",
          "headless",
          "--patch",
          patchPath,
          "--json",
          "Use subagent_freehand to create hello.txt containing subzero-ok.",
        ],
        {
          cwd: workdir,
          env: {
            ...process.env,
            DSH_HOME: dshHome,
            SUBZERO_E2E_DUMMY_KEY: "dummy-key-for-local-mock",
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      child.stdout.on("data", (d) => {
        stdout += d;
      });
      child.stderr.on("data", (d) => {
        stderr += d;
      });
      child.on("error", rejectExit);
      child.on("close", resolveExit);
      setTimeout(() => child.kill("SIGKILL"), 90_000).unref();
    });

    if (exitCode !== 0) {
      throw new Error(`dsh headless exited with ${exitCode}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    }

    const helloPath = join(workdir, "hello.txt");
    if (!existsSync(helloPath) || readFileSync(helloPath, "utf8") !== "subzero-ok") {
      throw new Error(`hello.txt was not created with expected content\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    }
    if (observations.parentCalls < 2 || observations.childCalls < 2) {
      throw new Error(`unexpected call counts: ${JSON.stringify(observations)}`);
    }
    if (!observations.childMeter.includes("[harness] turn 1")) {
      throw new Error(`child did not receive the meter line: ${observations.childMeter}`);
    }
    if (!stdout.includes("PARENT_DONE")) {
      throw new Error(`parent did not complete with child result\nSTDOUT:\n${stdout}`);
    }

    const subzeroTmpRoot = join(tmpdir(), "subzero-dsh");
    const childDirs = existsSync(subzeroTmpRoot) ? readdirSync(subzeroTmpRoot) : [];
    const matchingTranscript = childDirs
      .map((id) => join(subzeroTmpRoot, id, "transcript.json"))
      .find((p) => existsSync(p) && readFileSync(p, "utf8").includes("subzero-ok"));
    if (matchingTranscript === undefined) {
      throw new Error("no per-child transcript.json was persisted under os.tmpdir()/subzero-dsh");
    }

    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          parentCalls: observations.parentCalls,
          childCalls: observations.childCalls,
          childTools: observations.childTools,
          meterLine: observations.childMeter,
          childTranscript: matchingTranscript,
          helloFile: helloPath,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    server.close();
    rmSync(rootTmp, { recursive: true, force: true });
  }
}

await main();
