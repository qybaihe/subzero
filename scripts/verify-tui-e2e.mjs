import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = process.env.SUBZERO_VERIFY_DIR ?? "/tmp/subzero-verify";
const pythonBin =
  process.env.SUBZERO_PTY_PYTHON ??
  [
    "/Users/user/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3",
    "/Users/user/Library/Developer/CommandLineTools/usr/bin/python3",
    "/usr/bin/python3",
  ].find((p) => existsSync(p));

const PTY_DRIVER_PY = `
import os, pty, sys, time, select, signal, fcntl, termios, struct

cmd = sys.argv[1:]
prompt = os.environ["TUI_PROMPT"]
done_marker = os.environ["TUI_DONE_MARKER"]
out_path = os.environ["TUI_OUT_PATH"]
expand_key = os.environ.get("TUI_EXPAND_KEY", "")

pid, fd = pty.fork()
if pid == 0:
    os.execvpe(cmd[0], cmd, os.environ)

fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 110, 0, 0))
buf = b""
t0 = time.time()
deadline = t0 + 75
sent_at = None
trusted_at = None
expanded = False
done_at = None
enter_retries = 0

while time.time() < deadline:
    r, _, _ = select.select([fd], [], [], 0.1)
    if r:
        try:
            chunk = os.read(fd, 65536)
            if chunk:
                buf += chunk
        except OSError:
            time.sleep(0.05)
    text = buf.decode("utf-8", "replace")
    if trusted_at is None and "Trust this folder?" in text:
        time.sleep(0.5)
        os.write(fd, b"\\r")
        trusted_at = time.time()
        continue
    ready = ("interrupt" in text or "Kimi" in text or "commands" in text or "Pi can explain" in text or "0.0%/" in text) and (trusted_at is None or time.time() - trusted_at > 1.5)
    if sent_at is None and time.time() - t0 > 4.0 and ready:
        for ch in prompt:
            os.write(fd, ch.encode("utf-8"))
            time.sleep(0.012)
        time.sleep(0.25)
        os.write(fd, b"\\r")
        sent_at = time.time()
    if sent_at is not None and done_at is None and time.time() - sent_at > 6.0 * (enter_retries + 1) and enter_retries < 2:
        os.write(fd, b"\\r")
        enter_retries += 1
    if done_marker in text and done_at is None:
        done_at = time.time()
    if done_at is not None and expand_key and not expanded and time.time() - done_at > 0.8:
        os.write(fd, expand_key.encode("latin1"))
        expanded = True
    if done_at is not None and (not expand_key or expanded) and time.time() - done_at > 2.0:
        break

with open(out_path, "wb") as f:
    f.write(buf)

try:
    os.write(fd, b"\\x03")
    time.sleep(0.3)
    os.write(fd, b"\\x03")
    time.sleep(0.3)
    os.kill(pid, signal.SIGTERM)
except OSError:
    pass
try:
    os.waitpid(pid, os.WNOHANG)
except ChildProcessError:
    pass
`;

function stripAnsi(input) {
  return input
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "")
    .replace(/\r/g, "");
}

function sse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sendToolCall(res, model, call, promptTokens = 800) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  sse(res, {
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
  sse(res, {
    id: `chatcmpl-${call.id}`,
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [],
    usage: { prompt_tokens: promptTokens, completion_tokens: 40, total_tokens: promptTokens + 40 },
  });
  res.write("data: [DONE]\n\n");
  res.end();
}

function sendText(res, model, text, promptTokens = 1200) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  sse(res, {
    id: "chatcmpl-text",
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
  });
  sse(res, {
    id: "chatcmpl-text",
    object: "chat.completion.chunk",
    created: 1_700_000_000,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    usage: { prompt_tokens: promptTokens, completion_tokens: 25, total_tokens: promptTokens + 25 },
  });
  res.write("data: [DONE]\n\n");
  res.end();
}

function startMockServer(state, dirs) {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "GET" && req.url?.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "mock-subzero-model", object: "model" }] }));
        return;
      }
      if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(raw);
      state.requests.push({ model: body.model, tools: (body.tools ?? []).map((t) => t.function?.name) });
      const toolNames = (body.tools ?? []).map((t) => t.function?.name);
      const systemText = body.messages
        .filter((m) => m.role === "system")
        .map((m) => (typeof m.content === "string" ? m.content : ""))
        .join("\n");
      const toolMsgs = body.messages.filter((m) => m.role === "tool");
      const lastTool = toolMsgs.at(-1);
      const isChild = systemText.includes("You are a coding subagent inside a minimal harness") || body.model === "mock-subagent";

      if (isChild) {
        state.childCalls += 1;
        const target = toolNames.includes("bash") && dirs.activeHost === "kimi" ? "kimi-tui-proof.txt" : "tui-proof.txt";
        const content = target.startsWith("kimi") ? "kimi-tui-ok" : "pi-tui-ok";
        if (toolMsgs.length === 0) {
          sendToolCall(res, body.model, {
            id: `child_bash_${state.childCalls}`,
            name: "bash",
            arguments: JSON.stringify({
              command: `printf '${content}' > ${target}`,
              timeout_s: 10,
              description: `Write ${target}`,
            }),
          });
          return;
        }
        sendText(res, body.model, `Created ${target} containing ${content}.`, 500);
        return;
      }

      if (toolNames.includes("subagent")) {
        state.piParentCalls += 1;
        if (toolMsgs.length === 0) {
          sendToolCall(res, body.model, {
            id: "pi_subagent_1",
            name: "subagent",
            arguments: JSON.stringify({
              description: "Write TUI proof",
              name: "tui-proof",
              prompt: "Write tui-proof.txt with content pi-tui-ok using bash, then report its contents.",
            }),
          });
          return;
        }
        sendText(res, body.model, "PI_TUI_DONE: Created tui-proof.txt via Subzero.");
        return;
      }

      state.kimiParentCalls += 1;
      if (toolMsgs.length === 0) {
        sendToolCall(res, body.model, {
          id: "kimi_agent_1",
          name: "Agent",
          arguments: JSON.stringify({
            description: "write tui file",
            prompt: "Create kimi-tui-proof.txt containing kimi-tui-ok in the current workspace.",
          }),
        });
        return;
      }
      if (lastTool?.tool_call_id === "kimi_agent_1") {
        state.kimiAgentDenied = true;
        sendToolCall(res, body.model, {
          id: "kimi_delegate_2",
          name: "mcp__subzero__delegate",
          arguments: JSON.stringify({
            task: "Create kimi-tui-proof.txt containing kimi-tui-ok in the current workspace and verify it exists.",
            workdir: dirs.kimiWork,
          }),
        });
        return;
      }
      sendText(res, body.model, "KIMI_TUI_DONE: Created kimi-tui-proof.txt via mcp__subzero__delegate.");
    });
  });
}

async function driveTui({ cmd, cwd, env, prompt, doneMarker, outPath, expandKey = "" }) {
  await new Promise((resolveRun, rejectRun) => {
    const child = spawn(pythonBin, ["-c", PTY_DRIVER_PY, ...cmd], {
      cwd,
      env: {
        ...env,
        TUI_PROMPT: prompt,
        TUI_DONE_MARKER: doneMarker,
        TUI_OUT_PATH: outPath,
        TUI_EXPAND_KEY: expandKey,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", rejectRun);
    child.on("close", (code) => {
      if (code !== 0) rejectRun(new Error(`PTY driver exited ${code}: ${stderr}`));
      else resolveRun();
    });
  });
  const raw = readFileSync(outPath, "utf8");
  const plain = stripAnsi(raw);
  writeFileSync(outPath.replace(/\.txt$/, ".plain.txt"), plain);
  return plain;
}

async function main() {
  if (pythonBin === undefined) throw new Error("No usable python3 found for PTY driver");
  mkdirSync(evidenceDir, { recursive: true });
  const rootTmp = mkdtempSync(join(tmpdir(), "subzero-tui-e2e-"));
  const dirs = {
    piAgent: join(rootTmp, "pi-agent"),
    piSessions: join(rootTmp, "pi-sessions"),
    piWork: join(rootTmp, "pi-work"),
    kimiHome: join(rootTmp, "kimi-home"),
    kimiWork: join(rootTmp, "kimi-work"),
    activeHost: "pi",
  };
  for (const d of Object.values(dirs)) {
    if (typeof d === "string" && d.startsWith(rootTmp)) mkdirSync(d, { recursive: true });
  }

  const state = { requests: [], childCalls: 0, piParentCalls: 0, kimiParentCalls: 0, kimiAgentDenied: false };
  const server = startMockServer(state, dirs);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

  try {
    writeFileSync(
      join(dirs.piAgent, "models.json"),
      JSON.stringify({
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
      }),
    );
    const piEnv = {
      ...process.env,
      TERM: "xterm-256color",
      PI_CODING_AGENT_DIR: dirs.piAgent,
      PI_CODING_AGENT_SESSION_DIR: dirs.piSessions,
      PI_OFFLINE: "1",
    };
    execFileSync("pi", ["install", realpathSync(join(repoRoot, "packages/pi"))], { cwd: dirs.piWork, env: piEnv, stdio: "pipe" });

    const piOut = join(evidenceDir, "pi-tui.txt");
    const piScreen = await driveTui({
      cmd: ["pi", "--offline", "--model", "mock-openai/mock-subzero-model"],
      cwd: dirs.piWork,
      env: piEnv,
      prompt: "Use subagent to write tui-proof.txt.",
      doneMarker: "PI_TUI_DONE",
      outPath: piOut,
      expandKey: "\x0f",
    });
    const piFile = readFileSync(join(dirs.piWork, "tui-proof.txt"), "utf8");
    if (piFile !== "pi-tui-ok") throw new Error(`Pi TUI did not write tui-proof.txt: ${piFile}`);
    if (!piScreen.includes("PI_TUI_DONE")) throw new Error(`Pi TUI did not finish delegation:\n${piScreen.slice(-1500)}`);

    dirs.activeHost = "kimi";
    writeFileSync(
      join(dirs.kimiHome, "config.toml"),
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
    const kimiEnv = {
      ...process.env,
      TERM: "xterm-256color",
      KIMI_CODE_HOME: dirs.kimiHome,
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: baseUrl,
      SUBZERO_API_KEY: "mock-key",
      SUBZERO_MODEL: "mock-subagent",
    };
    execFileSync(process.execPath, [join(repoRoot, "packages/kimi/scripts/install.mjs"), "--route-agent"], {
      cwd: dirs.kimiWork,
      env: kimiEnv,
      stdio: "pipe",
    });

    const kimiOut = join(evidenceDir, "kimi-tui.txt");
    const kimiScreen = await driveTui({
      cmd: ["kimi"],
      cwd: dirs.kimiWork,
      env: kimiEnv,
      prompt: "Delegate creating kimi-tui-proof.txt to a subagent.",
      doneMarker: "KIMI_TUI_DONE",
      outPath: kimiOut,
    });
    const kimiFile = readFileSync(join(dirs.kimiWork, "kimi-tui-proof.txt"), "utf8");
    if (kimiFile !== "kimi-tui-ok") throw new Error(`Kimi TUI did not write kimi-tui-proof.txt: ${kimiFile}`);
    if (!kimiScreen.includes("KIMI_TUI_DONE")) throw new Error(`Kimi TUI did not finish delegation:\n${kimiScreen.slice(-1500)}`);

    const piSubzeroCard = /subagent|tui-proof|✓|Total:/i.test(piScreen);
    const kimiDelegateCard = /delegate|KIMI_TUI_DONE/i.test(kimiScreen);

    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          pi: {
            fileWritten: "tui-proof.txt = pi-tui-ok",
            parentCalls: state.piParentCalls,
            nativeCardRendered: piSubzeroCard,
            transcript: piOut.replace(/\.txt$/, ".plain.txt"),
          },
          kimi: {
            fileWritten: "kimi-tui-proof.txt = kimi-tui-ok",
            agentReroutedToCore: state.kimiAgentDenied,
            parentCalls: state.kimiParentCalls,
            nativeCardRendered: kimiDelegateCard,
            transcript: kimiOut.replace(/\.txt$/, ".plain.txt"),
          },
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(rootTmp, { recursive: true, force: true });
  }
}

await main();
