import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { formatMeter, runSubzero } from "@subzero/core";
import type { MeterSnapshot, SubzeroResult, SubzeroStopReason } from "@subzero/core";
import { DelegateArgumentsSchema, parseSessionDir, parseWorkdir, resolveModelConfig } from "./config.js";
import type { Workdir } from "./config.js";
import { createModelCaller } from "./providers.js";
import { createCodexSandboxExecutor } from "./sandbox.js";

export interface McpTextContent {
  readonly type: "text";
  readonly text: string;
}

export interface McpToolResult {
  readonly content: readonly [McpTextContent];
  readonly isError?: boolean;
}

function statusHeadline(result: SubzeroResult): string {
  switch (result.status) {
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
      const _exhaustive: never = result.status;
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

export function formatHandoff(options: {
  readonly result: SubzeroResult;
  readonly contextWindow?: number;
  readonly lastMeter?: MeterSnapshot;
}): string {
  const { result, contextWindow, lastMeter } = options;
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
  return `${statusHeadline(result)}\ntranscript: ${result.transcriptPath}\n\n${summary}\n\n${meter}`;
}

export async function runDelegate(options: {
  readonly rawArguments: unknown;
  readonly defaultWorkdir: Workdir;
  readonly signal: AbortSignal;
}): Promise<McpToolResult> {
  const parsed = DelegateArgumentsSchema.safeParse(options.rawArguments ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`).join("; ");
    return {
      content: [{ type: "text", text: `Invalid delegate arguments: ${issues}` }],
      isError: true,
    };
  }
  const args = parsed.data;

  try {
    const workdir = args.workdir === undefined ? options.defaultWorkdir : parseWorkdir(args.workdir);
    const sessionDir = parseSessionDir(join(workdir, ".subzero", "sessions", randomUUID()));
    const modelConfig = resolveModelConfig({ modelOverride: args.model });
    let lastMeter: MeterSnapshot | undefined;
    const result = await runSubzero({
      host: {
        route: modelConfig.route,
        callModel: createModelCaller(modelConfig),
        execBash: createCodexSandboxExecutor({ workdir }),
      },
      config: {
        workdir,
        sessionDir,
        policy: modelConfig.policy,
        ...(args.max_turns === undefined ? {} : { maxTurns: args.max_turns }),
        ...(args.max_cost_usd === undefined ? {} : { maxCostUsd: args.max_cost_usd }),
      },
      task: args.task,
      signal: options.signal,
      onEvent: (event) => {
        if (event.type === "meter") {
          lastMeter = event.snapshot;
        }
      },
    });

    return {
      content: [
        {
          type: "text",
          text: formatHandoff({
            result,
            ...(modelConfig.route.contextWindow === undefined ? {} : { contextWindow: modelConfig.route.contextWindow }),
            ...(lastMeter === undefined ? {} : { lastMeter }),
          }),
        },
      ],
      ...(isErrorStatus(result.status) ? { isError: true } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: "text", text: `Subzero delegate failed: ${message}` }],
      isError: true,
    };
  }
}
