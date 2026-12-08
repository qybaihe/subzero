import { emptyUsage, type ModelPrices, type SubzeroPolicy, type TimeoutSeconds, type TokenUsage } from "@subzero/core";
import type { Usage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  SubagentToolDetailsSchema,
  defaultSessionsRoot,
  executeSubagent,
  type SubagentToolDetails,
} from "./runner.js";
import { createSubagentRenderCall, renderSubagentResult } from "./render.js";
import {
  DEFAULT_TOOL_NAME,
  SubagentParamsError,
  SubagentToolParameters,
  parseSubagentRequest,
} from "./schema.js";

export const FALLBACK_TOOL_NAME = "freehand_subagent";
export const TOOL_NAME_FLAG = "subzero-tool-name";

export const SUBAGENT_TOOL_DESCRIPTION = [
  "Delegate one or more bounded tasks to Subzero's zero-bloat subagent engine with isolated context windows.",
  "Each child runs unattended on a single bash(command, timeout_s, description) tool with self-pruning transcript.json memory and a live [harness] usage meter.",
  "Use single mode ({ description, prompt, name?, cwd?, model?, thinking?, maxDurationS?, isolation? }) or parallel mode ({ tasks: [...], maxDurationS?, isolation? }, up to 8 tasks, max 4 concurrent).",
  'Set isolation: "worktree" for parallel code edits so each child works in a detached git worktree and returns a patch path.',
  "The child has no interactive user: give complete instructions and expect a concise handoff with files produced and verification results.",
].join(" ");

export interface SubzeroPiOptions {
  readonly toolName?: string;
  readonly sessionsRoot?: string;
  readonly maxConcurrency?: number;
  readonly policy?: SubzeroPolicy;
  readonly maxTurns?: number;
  readonly maxCostUsd?: number;
  readonly maxDurationS?: TimeoutSeconds;
}

export function toPiUsage(usage: TokenUsage, prices?: ModelPrices): Usage {
  const cacheRead = usage.cachedInputTokens;
  const cacheWrite = usage.cacheWriteTokens;
  const output = usage.outputTokens;
  const input = Math.max(0, usage.inputTokens - cacheRead - cacheWrite);
  const totalTokens = input + output + cacheRead + cacheWrite;
  if (prices === undefined) {
    return {
      input,
      cacheRead,
      cacheWrite,
      output,
      totalTokens,
      cost: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: usage.costUsd ?? 0,
      },
    };
  }
  const cacheWriteRate = prices.cacheWrite ?? prices.input;
  const inputCost = (input * prices.input) / 1_000_000;
  const cacheReadCost = (cacheRead * prices.cachedInput) / 1_000_000;
  const cacheWriteCost = (cacheWrite * cacheWriteRate) / 1_000_000;
  const outputCost = (output * prices.output) / 1_000_000;
  return {
    input,
    cacheRead,
    cacheWrite,
    output,
    totalTokens,
    cost: {
      input: inputCost,
      output: outputCost,
      cacheRead: cacheReadCost,
      cacheWrite: cacheWriteCost,
      total: usage.costUsd ?? inputCost + cacheReadCost + cacheWriteCost + outputCost,
    },
  };
}

function resolveRequestedToolName(pi: ExtensionAPI, explicitName?: string): { name: string; explicit: boolean } {
  if (explicitName !== undefined && explicitName.trim().length > 0) {
    return { name: explicitName.trim(), explicit: true };
  }
  const flag = pi.getFlag(TOOL_NAME_FLAG);
  if (typeof flag === "string" && flag.trim().length > 0) {
    return { name: flag.trim(), explicit: true };
  }
  const fromEnv = process.env.SUBZERO_PI_TOOL_NAME?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return { name: fromEnv, explicit: true };
  }
  return { name: DEFAULT_TOOL_NAME, explicit: false };
}

export function createSubzeroExtension(options: SubzeroPiOptions = {}): (pi: ExtensionAPI) => void {
  return (pi) => {
    if (options.toolName === undefined) {
      pi.registerFlag(TOOL_NAME_FLAG, {
        type: "string",
        description: `Tool name for the Subzero FreeHand subagent (default: ${DEFAULT_TOOL_NAME}, falls back to ${FALLBACK_TOOL_NAME} on conflict).`,
      });
    }

    let activeToolName: string | undefined;
    let activeSourcePath: string | undefined;
    const usageByToolCallId = new Map<string, { usage: TokenUsage; prices?: ModelPrices }>();

    const registerTool = (ctx: ExtensionContext): void => {
      const requested = resolveRequestedToolName(pi, options.toolName);
      const conflict = pi.getAllTools().some(
        (tool) => tool.name === requested.name && tool.sourceInfo.path !== activeSourcePath,
      );
      const chosen = conflict && !requested.explicit ? FALLBACK_TOOL_NAME : requested.name;

      const definition: ToolDefinition<typeof SubagentToolParameters, SubagentToolDetails> = {
        name: chosen,
        label: "Subzero",
        description: SUBAGENT_TOOL_DESCRIPTION,
        promptSnippet: "Delegate tasks to Subzero zero-bloat single-shell subagents (single or parallel)",
        promptGuidelines: [
          `Use ${chosen} to delegate well-scoped coding, research, or verification tasks to an isolated minimal agent loop.`,
          `When calling ${chosen}, write complete instructions in prompt because the subagent has no interactive user and cannot ask follow-up questions.`,
        ],
        parameters: SubagentToolParameters,
        renderCall: createSubagentRenderCall(chosen),
        renderResult: renderSubagentResult,
        async execute(toolCallId, params, signal, onUpdate, toolCtx) {
          let request;
          try {
            request = parseSubagentRequest(params, { defaultCwd: toolCtx.cwd });
          } catch (error) {
            if (error instanceof SubagentParamsError) {
              return {
                content: [{ type: "text", text: `Invalid subagent parameters: ${error.message}` }],
                details: {
                  mode: "single",
                  isError: true,
                  children: [],
                  usage: { ...emptyUsage(), turns: 0, toolCalls: 0, contextEdits: 0, elapsedMs: 0 },
                },
              };
            }
            throw error;
          }

          const result = await executeSubagent({
            request,
            registry: toolCtx.modelRegistry,
            ...(toolCtx.model === undefined ? {} : { parentModel: toolCtx.model }),
            ...(toolCtx.thinkingLevel === undefined ? {} : { defaultThinking: toolCtx.thinkingLevel }),
            sessionsRoot: options.sessionsRoot ?? defaultSessionsRoot(),
            ...(options.maxConcurrency === undefined ? {} : { maxConcurrency: options.maxConcurrency }),
            ...(options.policy === undefined ? {} : { policy: options.policy }),
            ...(options.maxTurns === undefined ? {} : { maxTurns: options.maxTurns }),
            ...(options.maxCostUsd === undefined ? {} : { maxCostUsd: options.maxCostUsd }),
            ...(options.maxDurationS === undefined ? {} : { maxDurationS: options.maxDurationS }),
            ...(signal === undefined ? {} : { signal }),
            onUpdate: (partial) => {
              onUpdate?.({
                content: [{ type: "text", text: partial.text }],
                details: partial.details,
              });
            },
          });

          usageByToolCallId.set(toolCallId, {
            usage: result.details.usage,
            ...(result.prices === undefined ? {} : { prices: result.prices }),
          });
          return {
            content: [{ type: "text", text: result.text }],
            details: result.details,
          };
        },
      };

      pi.registerTool(definition);
      const previousName = activeToolName;
      activeToolName = chosen;
      activeSourcePath = pi.getAllTools().find((tool) => tool.name === chosen)?.sourceInfo.path;
      if (previousName !== undefined && previousName !== chosen && ctx.hasUI) {
        ctx.ui.notify(`Subzero subagent tool registered as "${chosen}"`, "info");
      }
    };

    pi.on("session_start", (_event, ctx) => {
      registerTool(ctx);
    });

    pi.on("tool_result", (event) => {
      if (event.toolName !== activeToolName) {
        return undefined;
      }
      const entry = usageByToolCallId.get(event.toolCallId);
      usageByToolCallId.delete(event.toolCallId);
      const parsed = SubagentToolDetailsSchema.safeParse(event.details);
      const isError = parsed.success && parsed.data.isError;
      return {
        ...(isError ? { isError: true } : {}),
        ...(entry === undefined ? {} : { usage: toPiUsage(entry.usage, entry.prices) }),
      };
    });
  };
}

export default function subzeroPi(pi: ExtensionAPI): void {
  createSubzeroExtension()(pi);
}

export * from "./bash.js";
export * from "./model.js";
export * from "./render.js";
export * from "./runner.js";
export * from "./schema.js";
export * from "./transcript-map.js";
