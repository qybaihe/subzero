import type { Agent, AgentOptions } from "@deepseek-ai/dsh-agent";
import type { ReasoningEffortId } from "@deepseek-ai/dsh-llm";
import type { ModelRoute, ReasoningEffort } from "@subzero/core";
import { z } from "zod";

const CoreReasoningEffortSchema = z.enum(["none", "low", "medium", "high", "xhigh", "max"]);

export interface ResolvedChildRoute {
  readonly route: ModelRoute;
  readonly reasoningEffort?: ReasoningEffortId;
  readonly maxTokens?: number;
}

export function parentRouteOptions(parent: Agent): AgentOptions {
  const requestConfig = parent.session.requestHeader()?.config;
  if (requestConfig === undefined) {
    return { ...parent.options };
  }
  const {
    provider: _createdProvider,
    model: _createdModel,
    reasoningEffort: _createdReasoningEffort,
    ...createdOptions
  } = parent.options;
  return {
    ...createdOptions,
    provider: requestConfig.provider,
    model: requestConfig.model,
    ...(requestConfig.reasoningEffort === undefined ? {} : { reasoningEffort: requestConfig.reasoningEffort }),
  };
}

export function toCoreReasoningEffort(effort: ReasoningEffortId | undefined): ReasoningEffort | undefined {
  if (effort === undefined) {
    return undefined;
  }
  const parsed = CoreReasoningEffortSchema.safeParse(effort);
  return parsed.success ? parsed.data : undefined;
}

export function resolveChildRoute(parent: Agent, requested?: AgentOptions): ResolvedChildRoute {
  const inherited = parentRouteOptions(parent);
  const provider = requested?.provider ?? inherited.provider;
  const model = requested?.model ?? inherited.model;
  if (provider === undefined || model === undefined) {
    throw new Error("subzero: cannot resolve child model route (provider and model are required)");
  }
  const routeChanged = provider !== inherited.provider || model !== inherited.model;
  const reasoningEffort = requested?.reasoningEffort ?? (routeChanged ? undefined : inherited.reasoningEffort);
  const maxTokens = requested?.maxTokens ?? inherited.maxTokens;
  const coreEffort = toCoreReasoningEffort(reasoningEffort);
  return {
    route: {
      provider,
      model,
      ...(coreEffort === undefined ? {} : { reasoningEffort: coreEffort }),
    },
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
  };
}
