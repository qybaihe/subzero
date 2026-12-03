import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const benchDir = dirname(fileURLToPath(import.meta.url));
const inputPath = process.argv[2] ?? join(benchDir, "results", "kimi-k3.1-pro.jsonl");
const outputBase = inputPath.replace(/\.jsonl$/, "");

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function fmtInt(n) {
  return Math.round(n).toLocaleString("en-US");
}

function fmtSecs(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtUsd(n) {
  return `$${n.toFixed(4)}`;
}

function summarizeRows(rows) {
  const passed = rows.filter((r) => r.passed).length;
  const usageRows = rows.filter((r) => r.usage && !r.error);
  const totalInput = usageRows.map((r) => r.usage.totalInputTokens);
  const uncachedInput = usageRows.map((r) => r.usage.uncachedInputTokens);
  const cachedInput = usageRows.map((r) => r.usage.cacheReadTokens + r.usage.cacheWriteTokens);
  const output = usageRows.map((r) => r.usage.outputTokens);
  const cost = usageRows.map((r) => r.usage.costUsd);
  const wall = usageRows.map((r) => r.wallMs);
  const calls = usageRows.map((r) => r.modelCalls);
  return {
    runs: rows.length,
    passed,
    passRate: rows.length > 0 ? passed / rows.length : 0,
    totalInputTokens: { mean: mean(totalInput), p50: median(totalInput), min: Math.min(...totalInput), max: Math.max(...totalInput) },
    uncachedInputTokens: { mean: mean(uncachedInput), p50: median(uncachedInput) },
    cachedTokens: { mean: mean(cachedInput), p50: median(cachedInput) },
    outputTokens: { mean: mean(output), p50: median(output) },
    costUsd: { mean: mean(cost), p50: median(cost), min: Math.min(...cost), max: Math.max(...cost), total: cost.reduce((a, b) => a + b, 0) },
    wallMs: { mean: mean(wall), p50: median(wall), min: Math.min(...wall), max: Math.max(...wall) },
    modelCalls: { mean: mean(calls), p50: median(calls) },
  };
}

function ratio(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return "n/a";
  return `${(a / b).toFixed(2)}x`;
}

function main() {
  if (!existsSync(inputPath)) {
    throw new Error(`Missing results file: ${inputPath}`);
  }
  const rows = readFileSync(inputPath, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));

  const tasks = [...new Set(rows.map((r) => r.task))].sort();
  const perTask = {};
  for (const task of tasks) {
    const taskRows = rows.filter((r) => r.task === task);
    perTask[task] = {
      native: summarizeRows(taskRows.filter((r) => r.arm === "spawn")),
      subzero: summarizeRows(taskRows.filter((r) => r.arm === "subzero")),
    };
  }
  const overall = {
    native: summarizeRows(rows.filter((r) => r.arm === "spawn")),
    subzero: summarizeRows(rows.filter((r) => r.arm === "subzero")),
  };

  const first = rows[0];
  const metadata = {
    model: first?.model ?? "kth/kimi-k3.1-pro",
    effort: first?.effort ?? "high",
    generatedAt: new Date().toISOString(),
    totalRuns: rows.length,
    tasks: tasks.length,
    roundsPerArm: overall.native.runs / Math.max(1, tasks.length),
  };

  const lines = [
    `# Metered comparison: native spawn vs Subzero (${metadata.model})`,
    "",
    `- Model: \`${metadata.model}\` (reasoning effort: \`${metadata.effort}\`)`,
    `- Host: DeepSeek Harness \`0.2.2-rc.5\` (\`dsh --profile headless\`)`,
    `- Design: byte-identical task prompts passed directly to \`ctx.subagents.startActivation\` (\`spawn\` vs \`subzero\`), alternating arm order per round.`,
    `- Tasks: ${metadata.tasks} · Rounds per arm: ${metadata.roundsPerArm} · Total subagent runs: ${metadata.totalRuns}`,
    `- Pricing (per 1M tokens): uncached input $2.00 · cache read $0.20 · cache write $2.00 · output $10.00`,
    "",
    "## Overall results",
    "",
    "| Metric | Native `spawn` | Subzero | Ratio (Subzero / Native) |",
    "| :--- | ---: | ---: | ---: |",
    `| **Pass rate** | ${overall.native.passed}/${overall.native.runs} (${(overall.native.passRate * 100).toFixed(1)}%) | ${overall.subzero.passed}/${overall.subzero.runs} (${(overall.subzero.passRate * 100).toFixed(1)}%) | ${(overall.subzero.passed - overall.native.passed >= 0 ? "+" : "") + overall.subzero.passed - overall.native.passed} runs |`,
    `| **Mean total input tokens** (incl. cache) | ${fmtInt(overall.native.totalInputTokens.mean)} | ${fmtInt(overall.subzero.totalInputTokens.mean)} | **${ratio(overall.subzero.totalInputTokens.mean, overall.native.totalInputTokens.mean)}** |`,
    `| **Median (p50) total input tokens** | ${fmtInt(overall.native.totalInputTokens.p50)} | ${fmtInt(overall.subzero.totalInputTokens.p50)} | **${ratio(overall.subzero.totalInputTokens.p50, overall.native.totalInputTokens.p50)}** |`,
    `| Mean uncached input tokens | ${fmtInt(overall.native.uncachedInputTokens.mean)} | ${fmtInt(overall.subzero.uncachedInputTokens.mean)} | ${ratio(overall.subzero.uncachedInputTokens.mean, overall.native.uncachedInputTokens.mean)} |`,
    `| Mean cached tokens (read + write) | ${fmtInt(overall.native.cachedTokens.mean)} | ${fmtInt(overall.subzero.cachedTokens.mean)} | ${ratio(overall.subzero.cachedTokens.mean, overall.native.cachedTokens.mean)} |`,
    `| **Mean output tokens** | ${fmtInt(overall.native.outputTokens.mean)} | ${fmtInt(overall.subzero.outputTokens.mean)} | **${ratio(overall.subzero.outputTokens.mean, overall.native.outputTokens.mean)}** |`,
    `| **Mean cost per task** | ${fmtUsd(overall.native.costUsd.mean)} | ${fmtUsd(overall.subzero.costUsd.mean)} | **${ratio(overall.subzero.costUsd.mean, overall.native.costUsd.mean)}** |`,
    `| **Median (p50) child wall time** | ${fmtSecs(overall.native.wallMs.p50)} | ${fmtSecs(overall.subzero.wallMs.p50)} | **${ratio(overall.subzero.wallMs.p50, overall.native.wallMs.p50)}** |`,
    `| **Mean child wall time** | ${fmtSecs(overall.native.wallMs.mean)} | ${fmtSecs(overall.subzero.wallMs.mean)} | **${ratio(overall.subzero.wallMs.mean, overall.native.wallMs.mean)}** |`,
    `| Mean child model calls | ${overall.native.modelCalls.mean.toFixed(1)} | ${overall.subzero.modelCalls.mean.toFixed(1)} | ${ratio(overall.subzero.modelCalls.mean, overall.native.modelCalls.mean)} |`,
    "",
    "## Per-task results (mean across rounds)",
    "",
    "| Task | Native pass | Subzero pass | Native in-tok (mean) | Subzero in-tok (mean) | Native cost | Subzero cost | Native p50 time | Subzero p50 time |",
    "| :--- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const task of tasks) {
    const n = perTask[task].native;
    const s = perTask[task].subzero;
    lines.push(
      `| \`${task}\` | ${n.passed}/${n.runs} | ${s.passed}/${s.runs} | ${fmtInt(n.totalInputTokens.mean)} | ${fmtInt(s.totalInputTokens.mean)} | ${fmtUsd(n.costUsd.mean)} | ${fmtUsd(s.costUsd.mean)} | ${fmtSecs(n.wallMs.p50)} | ${fmtSecs(s.wallMs.p50)} |`,
    );
  }

  lines.push("", "## Run-to-run spread", "", "| Arm | Total input tokens (min to max) | Cost per task (min to max) | Child wall time (min to max) |", "| :--- | ---: | ---: | ---: |");
  for (const [label, stats] of [["Native `spawn`", overall.native], ["Subzero", overall.subzero]]) {
    lines.push(
      `| ${label} | ${fmtInt(stats.totalInputTokens.min)} to ${fmtInt(stats.totalInputTokens.max)} | ${fmtUsd(stats.costUsd.min)} to ${fmtUsd(stats.costUsd.max)} | ${fmtSecs(stats.wallMs.min)} to ${fmtSecs(stats.wallMs.max)} |`,
    );
  }

  const failures = rows.filter((r) => !r.passed || r.error);
  if (failures.length > 0) {
    lines.push("", "## Failed or errored runs", "", "| Task | Round | Arm | Passed | Stop reason | Detail |", "| :--- | :---: | :--- | :---: | :--- | :--- |");
    for (const f of failures) {
      const detail = String(f.error ?? f.failReason ?? f.diagnostic ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 180);
      lines.push(`| \`${f.task}\` | ${f.round} | ${f.arm} | ${f.passed} | ${f.stopReason ?? "error"} | ${detail} |`);
    }
  }

  const summary = { metadata, overall, perTask };
  writeFileSync(`${outputBase}-summary.json`, JSON.stringify(summary, null, 2));
  writeFileSync(`${outputBase}-summary.md`, lines.join("\n") + "\n");
  console.log(lines.join("\n"));
}

main();
