import type { ModelRequest, ModelResponse, ModelRoute, ReasoningEffort, SubzeroHost } from "@subzero/core";
import type { Api, Model } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import { ThinkingLevelSchema, type ThinkingLevel } from "./schema.js";
import { toModelResponse, toPiMessages, toPiTool } from "./transcript-map.js";

export type PiModelRegistry = Pick<
  ModelRegistry,
  "find" | "getAll" | "getAvailable" | "hasConfiguredAuth" | "streamSimple"
>;

export interface ResolvedChildModel {
  readonly model: Model<Api>;
  readonly thinking?: ThinkingLevel;
}

function splitThinkingSuffix(spec: string): { base: string; thinking?: ThinkingLevel } {
  const colon = spec.lastIndexOf(":");
  if (colon < 0) {
    return { base: spec };
  }
  const parsed = ThinkingLevelSchema.safeParse(spec.slice(colon + 1));
  if (!parsed.success) {
    return { base: spec };
  }
  return { base: spec.slice(0, colon), thinking: parsed.data };
}

function describeCandidates(models: readonly Model<Api>[]): string {
  return models.map((model) => `${model.provider}/${model.id}`).join(", ");
}

export function resolveChildModel(
  registry: PiModelRegistry,
  parentModel: Model<Api> | undefined,
  spec?: string,
): ResolvedChildModel {
  if (spec === undefined) {
    if (parentModel !== undefined) {
      return { model: parentModel };
    }
    const fallback = registry.getAvailable()[0];
    if (fallback === undefined) {
      throw new Error("No authenticated model is available in Pi. Run /login or configure an API key first.");
    }
    return { model: fallback };
  }

  const { base, thinking } = splitThinkingSuffix(spec.trim());
  const all = registry.getAll();
  const slash = base.indexOf("/");
  const providerPrefix = slash > 0 ? base.slice(0, slash) : undefined;
  const knownProvider =
    providerPrefix === undefined
      ? undefined
      : all.find((model) => model.provider.toLowerCase() === providerPrefix.toLowerCase())?.provider;

  if (knownProvider !== undefined) {
    const modelId = base.slice(slash + 1);
    const exact = registry.find(knownProvider, modelId);
    if (exact !== undefined) {
      if (!registry.hasConfiguredAuth(exact)) {
        throw new Error(`No credentials configured in Pi for provider "${exact.provider}".`);
      }
      return { model: exact, ...(thinking === undefined ? {} : { thinking }) };
    }
    const anchor = all.find((model) => model.provider === knownProvider);
    if (anchor === undefined) {
      throw new Error(`Unknown provider "${knownProvider}" in Pi.`);
    }
    if (!registry.hasConfiguredAuth(anchor)) {
      throw new Error(`No credentials configured in Pi for provider "${knownProvider}".`);
    }
    return {
      model: {
        ...anchor,
        id: modelId,
        name: modelId,
        ...(thinking !== undefined && thinking !== "off" ? { reasoning: true } : {}),
      },
      ...(thinking === undefined ? {} : { thinking }),
    };
  }

  const lowerBase = base.toLowerCase();
  const matches = all.filter(
    (model) => model.id.toLowerCase() === lowerBase || `${model.provider}/${model.id}`.toLowerCase() === lowerBase,
  );
  if (matches.length === 0) {
    throw new Error(`Model "${spec}" was not found in Pi's model registry.`);
  }
  const usable = matches.filter((model) => registry.hasConfiguredAuth(model));
  const selected = usable[0] ?? matches[0];
  if (selected === undefined) {
    throw new Error(`Model "${spec}" was not found in Pi's model registry.`);
  }
  if (usable.length > 1) {
    throw new Error(
      `Model "${spec}" is ambiguous across authenticated providers (${describeCandidates(usable)}). Use "provider/id".`,
    );
  }
  if (usable.length === 0) {
    throw new Error(`No credentials configured in Pi for "${spec}" (${describeCandidates(matches)}).`);
  }
  return { model: selected, ...(thinking === undefined ? {} : { thinking }) };
}

function toReasoningEffort(thinking: ThinkingLevel | undefined): ReasoningEffort | undefined {
  switch (thinking) {
    case undefined:
      return undefined;
    case "off":
      return "none";
    case "minimal":
      return "low";
    case "low":
    case "medium":
    case "high":
    case "xhigh":
    case "max":
      return thinking;
    default: {
      const _exhaustive: never = thinking;
      return _exhaustive;
    }
  }
}

export function toModelRoute(model: Model<Api>, thinking?: ThinkingLevel): ModelRoute {
  const reasoningEffort = toReasoningEffort(thinking);
  return {
    provider: model.provider,
    model: model.id,
    contextWindow: model.contextWindow,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  };
}

export interface PiModelCallerOptions {
  readonly registry: PiModelRegistry;
  readonly model: Model<Api>;
  readonly thinking?: ThinkingLevel;
  readonly sessionId: string;
  readonly onTextDelta?: (delta: string) => void;
}

export function createPiModelCaller(options: PiModelCallerOptions): SubzeroHost["callModel"] {
  const { model } = options;
  return async (request: ModelRequest): Promise<ModelResponse> => {
    const reasoning =
      options.thinking === undefined || options.thinking === "off" ? undefined : options.thinking;
    const bashSchema = request.tools[0];

    const stream = options.registry.streamSimple(
      model,
      {
        systemPrompt: request.systemPrompt,
        messages: toPiMessages(request.items, model),
        tools: [toPiTool(bashSchema)],
      },
      {
        signal: request.signal,
        sessionId: options.sessionId,
        ...(reasoning === undefined ? {} : { reasoning }),
      },
    );

    if (options.onTextDelta !== undefined) {
      const onTextDelta = options.onTextDelta;
      for await (const event of stream) {
        if (event.type === "text_delta") {
          onTextDelta(event.delta);
        }
      }
    }

    return toModelResponse(await stream.result());
  };
}
