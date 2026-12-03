#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatMeter } from "@subzero/core";
import type { MeterSnapshot, SubzeroResult, SubzeroStopReason } from "@subzero/core";
import { startStdioServer } from "@subzero/mcp";
import { parseWorkdir, resolveModelConfig } from "./config.js";
import { createCodexSandboxExecutor, resolveCodexBinary } from "./sandbox.js";

function statusHeadline(status: SubzeroStopReason): string {
  switch (status) {
    case "completed":
      return "Subzero completed";
    case "bypassed_policy":
      return "Subzero bypassed by model policy; use a native Codex subagent for this model";
    case "max_turns":
      return "Subzero stopped at max_turns";
    case "max_cost":
      return "Subzero stopped at max_cost_usd";
    case "aborted":
      return "Subzero aborted";
    case "refusal":
      return "Subzero refused";
    case "error":
      return "Subzero failed";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function isErrorStatus(status: SubzeroStopReason): boolean {
  switch (status) {
    case "error":
    case "aborted":
    case "refusal":
      return true;
    case "completed":
    case "bypassed_policy":
    case "max_turns":
    case "max_cost":
      return false;
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function formatCodexHandoff(
  result: SubzeroResult,
  lastMeter: MeterSnapshot | undefined,
  contextWindow?: number,
): { readonly text: string; readonly isError: boolean } {
  const meter = formatMeter({
    turn: result.usage.turns,
    contextTokens: lastMeter?.contextTokens ?? result.usage.inputTokens,
    ...(contextWindow === undefined ? {} : { contextWindow }),
    inputTokens: result.usage.inputTokens,
    cachedInputTokens: result.usage.cachedInputTokens,
    outputTokens: result.usage.outputTokens,
    ...(result.usage.costUsd === undefined ? {} : { costUsd: result.usage.costUsd }),
    elapsedMs: result.usage.elapsedMs,
    contextEdits: result.usage.contextEdits,
    tokensSinceLastEdit: lastMeter?.tokensSinceLastEdit ?? 0,
  });
  const summary = result.summary.trim().length > 0 ? result.summary.trim() : "(no summary returned)";
  return {
    text: `${statusHeadline(result.status)}\ntranscript: ${result.transcriptPath}\n\n${summary}\n\n${meter}`,
    isError: isErrorStatus(result.status),
  };
}

async function main(): Promise<void> {
  const cwd = parseWorkdir(process.cwd());
  await startStdioServer({
    cwd,
    resolveModel: (modelOverride) => resolveModelConfig({ modelOverride }).mcp,
    createExecBash: (workdir) =>
      createCodexSandboxExecutor({
        workdir: parseWorkdir(workdir),
        codexBin: resolveCodexBinary(),
      }),
    sessionDirFor: () => join(tmpdir(), "subzero-codex", randomUUID()),
    policy: resolveModelConfig({}).policy,
    formatOutcome: (result, lastMeter) =>
      formatCodexHandoff(result, lastMeter, resolveModelConfig({}).mcp.contextWindow),
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`subzero-codex failed to start: ${message}\n`);
  process.exit(1);
});
