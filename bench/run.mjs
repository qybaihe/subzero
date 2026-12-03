import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const benchDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(benchDir, "..");
const tasksDir = join(benchDir, "tasks");
const resultsDir = join(benchDir, "results");

function parseArgs(argv) {
  const options = { rounds: 3, concurrency: 3, model: "kth/kimi-k3.1-pro", effort: "high", tasks: undefined };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--rounds") options.rounds = Number(argv[++i]);
    else if (arg === "--concurrency") options.concurrency = Number(argv[++i]);
    else if (arg === "--model") options.model = argv[++i];
    else if (arg === "--effort") options.effort = argv[++i];
    else if (arg === "--tasks") options.tasks = argv[++i].split(",").map((s) => s.trim());
  }
  return options;
}

function loadCompleted(outJsonl) {
  const done = new Map();
  if (!existsSync(outJsonl)) return done;
  for (const line of readFileSync(outJsonl, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    done.set(`${row.task}:${row.round}:${row.arm}`, row);
  }
  return done;
}

function buildPatchFile(patchPath, driverPath, model, effort) {
  const yaml = [
    "- id: llm-pi-ai",
    "  name: '@deepseek-ai/dsh-llm-pi-ai'",
    "  config:",
    "    providers:",
    "      magpie:",
    "        displayName: Magpie",
    "        apiKeyEnv: SUBZERO_BENCH_GATEWAY_KEY",
    "        api: openai-completions",
    `        baseURL: ${process.env.SUBZERO_BENCH_BASE_URL ?? "http://127.0.0.1:3425/v1"}`,
    "        models:",
    `          - id: ${model}`,
    "            name: Kimi K3.1 Pro",
    "            contextWindow: 1048576",
    "            maxTokens: 65536",
    "            input: [text, image]",
    "            reasoningEfforts:",
    "              low: low",
    "              high: high",
    "              max: max",
    "        streamIdleTimeoutMs: 600000",
    "- id: agent-default-model",
    "  config:",
    "    provider: magpie",
    `    model: ${model}`,
    `    reasoningEffort: ${effort}`,
    "- id: llm-deepseek",
    "  disabled: true",
    "- id: llm-deepseek-account",
    "  disabled: true",
    "- id: session-title-llm",
    "  disabled: true",
    "- id: tool-subagent",
    "  name: '@deepseek-ai/dsh-tool-subagent'",
    "  config:",
    "    provider: spawn",
    "    toolName: subagent",
    "    modelSelection: true",
    "- insert:",
    "    - id: subzero",
    "      name: '@subzero/dsh'",
    "      config:",
    "        policy:",
    "          mode: always",
    "        prices:",
    "          input: 2.0",
    "          cachedInput: 0.2",
    "          cacheWrite: 2.0",
    "          output: 10.0",
    "    - id: subzero-bench-driver",
    `      name: ${JSON.stringify(driverPath)}`,
    "      config: {}",
    "",
  ].join("\n");
  writeFileSync(patchPath, yaml);
}

function runVerifier(verifyPath, workdir) {
  const result = spawnSync(process.execPath, [verifyPath, workdir], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 60_000,
  });
  try {
    const parsed = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}");
    return { passed: result.status === 0 && parsed.passed === true, reason: parsed.reason };
  } catch {
    return { passed: false, reason: `verifier exit ${result.status}: ${result.stderr.slice(0, 300)}` };
  }
}

async function executeOne({ taskSlug, round, arm, model, effort }) {
  const taskDir = join(tasksDir, taskSlug);
  const rootTmp = mkdtempSync(join(tmpdir(), `sz-run-${arm}-`));
  const workdir = join(rootTmp, "work");
  const dshHome = join(rootTmp, "dsh-home");
  const profileModules = join(dshHome, "profiles", "headless", "node_modules", "@subzero");
  mkdirSync(profileModules, { recursive: true });
  symlinkSync(join(repoRoot, "packages", "dsh"), join(profileModules, "dsh"), "dir");
  cpSync(join(taskDir, "project"), workdir, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: workdir });

  const patchPath = join(rootTmp, "run.patch.yml");
  buildPatchFile(patchPath, join(benchDir, "direct-delegate.mjs"), model, effort);
  const outFile = join(rootTmp, "metrics.json");

  const env = {
    ...process.env,
    DSH_HOME: dshHome,
    SUBZERO_BENCH_GATEWAY_KEY: process.env.MAGPIE_GATEWAY_KEY ?? "local-gateway",
    SUBZERO_BENCH_PROVIDER: arm,
    SUBZERO_BENCH_WORKDIR: workdir,
    SUBZERO_BENCH_PROMPT_FILE: join(taskDir, "prompt.md"),
    SUBZERO_BENCH_OUT: outFile,
    SUBZERO_BENCH_MODEL: model,
    SUBZERO_BENCH_EFFORT: effort,
  };

  const cliStart = performance.now();
  const exitCode = await new Promise((resolveExit, rejectExit) => {
    const child = spawn("dsh", ["--profile", "headless", "--patch", patchPath, "delegated run"], {
      cwd: workdir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", rejectExit);
    child.on("close", (code) => {
      if (code !== 0 && !existsSync(outFile)) {
        writeFileSync(outFile, JSON.stringify({ error: `dsh exited ${code}: ${stderr.slice(-1500)}` }));
      }
      resolveExit(code);
    });
    setTimeout(() => child.kill("SIGKILL"), 960_000).unref();
  });

  let metrics = {};
  try {
    metrics = JSON.parse(readFileSync(outFile, "utf8"));
  } catch (error) {
    metrics = { error: `missing metrics: ${error.message}` };
  }
  const verdict = runVerifier(join(taskDir, "verify.mjs"), workdir);
  const row = {
    task: taskSlug,
    round,
    arm,
    model,
    effort,
    cliExitCode: exitCode,
    passed: verdict.passed,
    failReason: verdict.reason,
    recordedAt: new Date().toISOString(),
    totalWallMs: performance.now() - cliStart,
    ...metrics,
  };
  rmSync(rootTmp, { recursive: true, force: true });
  return row;
}

async function main() {
  const options = parseArgs(process.argv);
  mkdirSync(resultsDir, { recursive: true });
  const outJsonl = join(resultsDir, "kimi-k3.1-pro.jsonl");
  const completed = loadCompleted(outJsonl);

  const allTasks = readdirSync(tasksDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const tasks = options.tasks ?? allTasks;

  const queue = [];
  for (let round = 1; round <= options.rounds; round += 1) {
    for (const task of tasks) {
      const arms = round % 2 === 1 ? ["spawn", "subzero"] : ["subzero", "spawn"];
      for (const arm of arms) {
        const key = `${task}:${round}:${arm}`;
        if (!completed.has(key)) {
          queue.push({ taskSlug: task, round, arm, model: options.model, effort: options.effort, key });
        }
      }
    }
  }

  console.log(`Planned runs: ${queue.length} (${tasks.length} tasks x ${options.rounds} rounds x 2 arms, concurrency=${options.concurrency})`);
  let cursor = 0;
  let finished = 0;
  const failures = [];

  async function worker() {
    while (cursor < queue.length) {
      const job = queue[cursor++];
      const t0 = Date.now();
      const row = await executeOne(job);
      appendFileSync(outJsonl, JSON.stringify(row) + "\n");
      finished += 1;
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      const usage = row.usage
        ? `in=${row.usage.totalInputTokens} out=${row.usage.outputTokens} $${row.usage.costUsd.toFixed(4)} calls=${row.modelCalls}`
        : `error=${String(row.error ?? row.diagnostic ?? "").slice(0, 120)}`;
      console.log(
        `[${finished}/${queue.length}] ${row.task} r${row.round} ${row.arm.padEnd(7)} pass=${row.passed} ${secs}s ${usage}`,
      );
      if (row.error || !row.passed) failures.push(row);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, () => worker()));
  console.log(`Done. Failures: ${failures.length}. Raw data: ${outJsonl}`);
}

await main();
