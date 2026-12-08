import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "@deepseek-ai/cordis";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type {
  ResolvedSubagentStartRequest,
  SubagentActivation,
  SubagentCapabilities,
  SubagentProvider,
  SubagentResult,
  SubagentRun,
  SubagentStopReason,
} from "@deepseek-ai/dsh-subagent";
import { pruneStaleSessions, runSubzero } from "@subzero/core";
import type { ModelRoute, SubzeroEvent, SubzeroHost, SubzeroResult, SubzeroStopReason } from "@subzero/core";
import type { DshPluginConfig } from "./config.js";
import { toSubzeroConfig } from "./config.js";
import { parseSessionId } from "./ids.js";
import { createImageAdmitter, promptToTask, toModelCallError, transcriptToMessages } from "./messages.js";
import { resolveChildRoute } from "./route.js";
import { createBashExecutor } from "./shell.js";
import { createRunHandle, settleRunResult } from "./settlement.js";
import { collectModelResponse } from "./stream.js";

declare module "@deepseek-ai/dsh-subagent" {
  interface SubagentStopReasonMap {
    max_turns: "max_turns";
    max_cost: "max_cost";
    max_duration: "max_duration";
  }
}

export const SUBZERO_CAPABILITIES: SubagentCapabilities = Object.freeze({
  agentOptions: true,
  agentPreset: false,
  outputSchema: false,
  depthLimit: false,
});

export function mapStopReason(status: SubzeroStopReason): SubagentStopReason {
  switch (status) {
    case "completed":
      return "completed";
    case "aborted":
      return "aborted";
    case "refusal":
      return "refusal";
    case "max_turns":
      return "max_turns";
    case "max_cost":
      return "max_cost";
    case "max_duration":
      return "max_duration";
    case "error":
    case "bypassed_policy":
      return "error";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function subzeroResultToSubagentResult(
  result: SubzeroResult,
  lastMeterLine: string | undefined,
): SubagentResult {
  const output: ContentBlock[] = [];
  if (result.summary.trim().length > 0) {
    output.push({ type: "text", text: result.summary });
  }
  if (lastMeterLine !== undefined && lastMeterLine.length > 0) {
    output.push({ type: "text", text: lastMeterLine });
  }
  const needsDiagnostic =
    result.status === "error" ||
    result.status === "max_turns" ||
    result.status === "max_cost" ||
    result.status === "max_duration" ||
    result.status === "bypassed_policy";
  return {
    output,
    stopReason: mapStopReason(result.status),
    ...(needsDiagnostic && result.summary.trim().length > 0 ? { diagnostic: result.summary } : {}),
  };
}

export class SubzeroSubagentProvider implements SubagentProvider {
  readonly name: string;
  readonly capabilities = SUBZERO_CAPABILITIES;
  readonly inheritsParentContext = false;

  constructor(
    private readonly ctx: Context,
    private readonly config: DshPluginConfig,
  ) {
    this.name = config.providerName;
  }

  async start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    request.signal.throwIfAborted();
    const childSessionId = parseSessionId(randomUUID());
    const cwd = request.cwd ?? request.parent.session.header.cwd ?? process.cwd();
    const sessionsRoot = join(tmpdir(), "subzero-dsh");
    try {
      pruneStaleSessions(sessionsRoot, { excludeNames: new Set([childSessionId]) });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.ctx.logger.warn(`subzero: stale session prune failed: ${detail}`);
    }
    const sessionDir = join(sessionsRoot, childSessionId);
    mkdirSync(sessionDir, { recursive: true });

    const resolvedRoute = resolveChildRoute(request.parent, request.agentOptions);
    const attachments = this.ctx.get("attachments");
    const admitImage = createImageAdmitter(attachments);
    const task = promptToTask(request.prompt, attachments);
    const subzeroConfig = toSubzeroConfig(this.config, cwd, sessionDir);
    const execBash = createBashExecutor(this.ctx, request.parent, childSessionId, cwd);
    const baseRoute = resolvedRoute.route;

    let contextWindow: number | undefined;
    const host: SubzeroHost = {
      get route(): ModelRoute {
        return contextWindow === undefined ? baseRoute : { ...baseRoute, contextWindow };
      },
      callModel: async (modelRequest) => {
        try {
          const prepared = await this.ctx.llm.prepareCall(
            {
              provider: baseRoute.provider,
              model: baseRoute.model,
              ...(resolvedRoute.reasoningEffort === undefined
                ? {}
                : { reasoningEffort: resolvedRoute.reasoningEffort }),
              ...(resolvedRoute.maxTokens === undefined ? {} : { maxTokens: resolvedRoute.maxTokens }),
            },
            modelRequest.signal,
          );
          if (prepared.context !== undefined) {
            contextWindow = prepared.context.contextWindow;
          }
          const messages = await transcriptToMessages(modelRequest.items, baseRoute, admitImage);
          return await collectModelResponse(
            prepared.stream({
              provider: baseRoute.provider,
              model: baseRoute.model,
              ...(prepared.config.reasoningEffort === undefined
                ? {}
                : { reasoningEffort: prepared.config.reasoningEffort }),
              ...(prepared.config.maxTokens === undefined ? {} : { maxTokens: prepared.config.maxTokens }),
              messages,
              system: modelRequest.systemPrompt,
              tools: modelRequest.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parameters: { ...tool.parameters },
              })),
              signal: modelRequest.signal,
              sessionId: childSessionId,
            }),
            modelRequest.signal,
          );
        } catch (error) {
          throw toModelCallError(error, "subzero: model call failed");
        }
      },
      execBash,
    };

    const runController = new AbortController();
    let resolveCancelled: (result: SubagentResult) => void = () => undefined;
    const cancellationPromise = new Promise<SubagentResult>((resolve) => {
      resolveCancelled = resolve;
    });
    let cancelled = false;
    let lastMeterLine: string | undefined;
    let fallbackActivation: SubagentActivation | undefined;
    let fallbackController: AbortController | undefined;

    const onEvent = (event: SubzeroEvent): void => {
      if (event.type === "meter") {
        lastMeterLine = event.line;
      }
    };

    const collectOutput = (): readonly ContentBlock[] =>
      lastMeterLine === undefined ? [] : [{ type: "text", text: lastMeterLine }];

    const cancelRun = (): void => {
      if (cancelled) {
        return;
      }
      cancelled = true;
      runController.abort();
      fallbackController?.abort();
      resolveCancelled({ output: collectOutput(), stopReason: "aborted" });
    };

    const onAbort = (): void => {
      cancelRun();
    };
    request.signal.addEventListener("abort", onAbort, { once: true });

    const runFallback = async (bypassed: SubzeroResult): Promise<SubagentResult> => {
      if (runController.signal.aborted || this.ctx.subagents.getProvider(this.config.fallbackProvider) === undefined) {
        return subzeroResultToSubagentResult(bypassed, lastMeterLine);
      }
      fallbackController = new AbortController();
      const activation = await this.ctx.subagents.startActivation({
        provider: this.config.fallbackProvider,
        label: request.label ?? "subzero-spawn-fallback",
        prompt: [...request.prompt],
        parent: request.parent,
        cwd,
        ...(request.agentOptions === undefined ? {} : { agentOptions: request.agentOptions }),
        signal: fallbackController.signal,
        delivery: "caller",
      });
      fallbackActivation = activation;
      if (runController.signal.aborted) {
        fallbackController.abort();
        await activation.dispose();
        return { output: collectOutput(), stopReason: "aborted" };
      }
      return activation.result;
    };

    const execute = async (): Promise<SubagentResult> => {
      const result = await runSubzero({
        host,
        config: subzeroConfig,
        task,
        signal: runController.signal,
        onEvent,
      });
      if (result.status === "bypassed_policy") {
        return runFallback(result);
      }
      return subzeroResultToSubagentResult(result, lastMeterLine);
    };

    const attempt = (): Promise<SubagentResult> => Promise.race([execute(), cancellationPromise]);

    const result = settleRunResult({
      attempt,
      collectOutput,
      cancelled: () => cancelled,
      onError: (error) => {
        this.ctx.logger.warn(`subzero: child ${childSessionId} failed: ${error.message}`);
      },
      signal: request.signal,
      onAbort,
    });

    return createRunHandle({
      id: childSessionId,
      result,
      signal: request.signal,
      onAbort,
      requestCancel: cancelRun,
      teardown: async () => {
        await fallbackActivation?.dispose();
        await result.catch(() => undefined);
      },
    });
  }
}
