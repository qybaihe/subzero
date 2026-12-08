#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { formatMeter } from "@subzero/core";
import type { MeterSnapshot, SubzeroResult, SubzeroStopReason } from "@subzero/core";
import { DelegateInputSchema, startStdioServer } from "@subzero/mcp";
import { parseWorkdir, resolveModelConfig } from "./config.js";
import { createCodexSandboxExecutor, resolveCodexBinary } from "./sandbox.js";
import { collectAncestorPids, resolveDelegateWorkdir } from "./workdir.js";

const DELEGATE_TOOL_DESCRIPTION =
  "Run a FreeHand-style minimal-loop coding subagent in an isolated session with a single bash tool, self-editable transcript, and per-turn meter. " +
  "Pass task for one child or tasks (1-8 items) for parallel children; isolation=\"worktree\" runs in a detached git worktree and returns changes.patch, and max_duration_s caps wall time. " +
  "Pass the current workspace's absolute path in workdir when known; once the SessionStart hook is trusted, workdir is optional. " +
  "Returns the handoff summary and final [harness] meter line.";

const WORKDIR_PARAM_DESCRIPTION =
  "Absolute path to the current user workspace directory. Recommended when known; if omitted, Subzero uses SUBZERO_WORKDIR, " +
  "then the workspace recorded for this Codex session by the plugin's trusted SessionStart hook, " +
  "and returns an error if neither is available when launched from the Codex plugin cache.";

const CodexDelegateInputSchema = DelegateInputSchema.extend({
  workdir: z.string().min(1).optional().describe(WORKDIR_PARAM_DESCRIPTION),
});

const ListToolsRequestSchema = z.object({
  method: z.literal("tools/list"),
  params: z.object({ cursor: z.string().optional() }).optional(),
});

const McpInputJsonSchema = z
  .object({
    type: z.literal("object"),
    properties: z.record(z.string(), z.unknown()).optional(),
    required: z.array(z.string()).optional(),
  })
  .loose();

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
    case "max_duration":
      return "Subzero stopped at max_duration_s";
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
    case "max_duration":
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
  const serverCwd = parseWorkdir(process.cwd());
  const ancestorPids = collectAncestorPids();
  const configuredWorkdir = process.env.SUBZERO_WORKDIR?.trim();
  const defaultCwd =
    configuredWorkdir !== undefined && configuredWorkdir.length > 0
      ? parseWorkdir(configuredWorkdir)
      : serverCwd;
  const server = await startStdioServer({
    cwd: defaultCwd,
    resolveModel: (modelOverride) => resolveModelConfig({ modelOverride }).mcp,
    resolveWorkdir: (requestedWorkdir) =>
      resolveDelegateWorkdir({ requestedWorkdir, serverCwd, ancestorPids }),
    createExecBash: (effectiveWorkdir) =>
      createCodexSandboxExecutor({
        workdir: parseWorkdir(effectiveWorkdir),
        codexBin: resolveCodexBinary(),
      }),
    sessionDirFor: () => join(tmpdir(), "subzero-codex", randomUUID()),
    policy: resolveModelConfig({}).policy,
    formatOutcome: (result, lastMeter) =>
      formatCodexHandoff(result, lastMeter, resolveModelConfig({}).mcp.contextWindow),
  });

  const inputSchema = McpInputJsonSchema.parse(z.toJSONSchema(CodexDelegateInputSchema));
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      {
        name: "delegate",
        title: "Delegate to Subzero",
        description: DELEGATE_TOOL_DESCRIPTION,
        inputSchema,
      },
    ],
  }));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`subzero-codex failed to start: ${message}\n`);
  process.exit(1);
});
