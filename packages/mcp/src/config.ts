import { ModelCallError } from "@subzero/core";
import type { ModelPrices, ReasoningEffort } from "@subzero/core";
import { z } from "zod";

export const PROVIDER_KINDS = ["openai-chat", "openai-responses", "anthropic"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

const ProviderEnvSchema = z
  .enum(["openai", "openai-chat", "chat", "openai-responses", "responses", "anthropic"])
  .optional();

const OptionalUrlSchema = z.string().url().optional();
const OptionalPositiveNumberSchema = z.coerce.number().positive().optional();
const OptionalPositiveIntSchema = z.coerce.number().int().positive().optional();
const ReasoningEffortSchema = z.enum(["none", "low", "medium", "high", "xhigh", "max"]).optional();

const BooleanFlagSchema = z
  .enum(["1", "0", "true", "false", "yes", "no", "on", "off"])
  .optional();

const PriceSchema = z.coerce.number().nonnegative();

export const EnvConfigSchema = z.object({
  SUBZERO_PROVIDER: ProviderEnvSchema,
  SUBZERO_MODEL: z.string().min(1).optional(),
  SUBZERO_API_BASE: OptionalUrlSchema,
  SUBZERO_API_KEY: z.string().min(1).optional(),
  SUBZERO_STREAM: BooleanFlagSchema,
  SUBZERO_MAX_TOKENS: OptionalPositiveIntSchema,
  SUBZERO_CONTEXT_WINDOW: OptionalPositiveIntSchema,
  SUBZERO_REASONING_EFFORT: ReasoningEffortSchema,
  SUBZERO_MAX_RETRIES: z.coerce.number().int().min(0).max(10).optional(),
  SUBZERO_RETRY_BASE_MS: OptionalPositiveIntSchema,
  SUBZERO_STREAM_IDLE_TIMEOUT_MS: OptionalPositiveIntSchema,
  SUBZERO_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(32).optional(),
  SUBZERO_PRICE_INPUT: PriceSchema.optional(),
  SUBZERO_PRICE_CACHED_INPUT: PriceSchema.optional(),
  SUBZERO_PRICE_CACHE_WRITE: PriceSchema.optional(),
  SUBZERO_PRICE_OUTPUT: PriceSchema.optional(),
  SUBZERO_MAX_BASH_OUTPUT_CHARS: OptionalPositiveIntSchema,
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().min(1).optional(),
  DEEPSEEK_API_KEY: z.string().min(1).optional(),
  MOONSHOT_API_KEY: z.string().min(1).optional(),
});

export type EnvConfig = z.infer<typeof EnvConfigSchema>;

export interface ResolvedModelConfig {
  readonly provider: ProviderKind;
  readonly model: string;
  readonly apiBase: string;
  readonly apiKey?: string;
  readonly stream: boolean;
  readonly maxTokens: number;
  readonly maxRetries?: number;
  readonly retryBaseMs?: number;
  readonly streamIdleTimeoutMs?: number;
  readonly maxConcurrency?: number;
  readonly contextWindow?: number;
  readonly reasoningEffort?: ReasoningEffort;
  readonly prices?: ModelPrices;
}

export const DEFAULT_MAX_TOKENS = 16_384;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_RETRY_BASE_MS = 500;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000;
export const DEFAULT_MAX_CONCURRENCY = 4;

function parseBooleanFlag(value: z.infer<typeof BooleanFlagSchema>, fallback: boolean): boolean {
  switch (value) {
    case undefined:
      return fallback;
    case "1":
    case "true":
    case "yes":
    case "on":
      return true;
    case "0":
    case "false":
    case "no":
    case "off":
      return false;
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

function inferProvider(env: EnvConfig, model: string | undefined): ProviderKind {
  switch (env.SUBZERO_PROVIDER) {
    case "anthropic":
      return "anthropic";
    case "openai":
    case "openai-responses":
    case "responses":
      return "openai-responses";
    case "openai-chat":
    case "chat":
      return "openai-chat";
    case undefined:
      break;
    default: {
      const _exhaustive: never = env.SUBZERO_PROVIDER;
      return _exhaustive;
    }
  }

  const candidate = model ?? env.SUBZERO_MODEL;
  const hasNonAnthropicKey =
    env.SUBZERO_API_KEY !== undefined ||
    env.OPENAI_API_KEY !== undefined ||
    env.DEEPSEEK_API_KEY !== undefined ||
    env.MOONSHOT_API_KEY !== undefined;
  if (candidate?.startsWith("claude-") === true || (env.ANTHROPIC_API_KEY !== undefined && !hasNonAnthropicKey)) {
    return "anthropic";
  }
  if (
    candidate !== undefined &&
    /^(gpt-[56]|o[134]|codex)/.test(candidate) &&
    (env.SUBZERO_API_BASE === undefined || env.SUBZERO_API_BASE.includes("api.openai.com"))
  ) {
    return "openai-responses";
  }
  return "openai-chat";
}

function resolveApiKey(env: EnvConfig, provider: ProviderKind): string | undefined {
  if (provider === "anthropic") {
    return env.SUBZERO_API_KEY ?? env.ANTHROPIC_API_KEY;
  }
  return env.SUBZERO_API_KEY ?? env.OPENAI_API_KEY ?? env.DEEPSEEK_API_KEY ?? env.MOONSHOT_API_KEY;
}

function resolveApiBase(env: EnvConfig, provider: ProviderKind): string {
  if (env.SUBZERO_API_BASE !== undefined) {
    return env.SUBZERO_API_BASE;
  }
  if (provider === "anthropic") {
    return "https://api.anthropic.com";
  }
  if (env.OPENAI_API_KEY === undefined && env.SUBZERO_API_KEY === undefined) {
    if (env.DEEPSEEK_API_KEY !== undefined) {
      return "https://api.deepseek.com/v1";
    }
    if (env.MOONSHOT_API_KEY !== undefined) {
      return "https://api.moonshot.ai/v1";
    }
  }
  return "https://api.openai.com/v1";
}

function resolveDefaultModel(env: EnvConfig, provider: ProviderKind): string {
  const fallback = provider === "anthropic" ? "claude-opus-4-6" : "gpt-6-astra";
  return (
    env.SUBZERO_MODEL ??
    (provider === "anthropic" ? env.ANTHROPIC_MODEL : env.OPENAI_MODEL) ??
    fallback
  );
}

function resolvePrices(env: EnvConfig): ModelPrices | undefined {
  if (env.SUBZERO_PRICE_INPUT === undefined || env.SUBZERO_PRICE_OUTPUT === undefined) {
    return undefined;
  }
  return {
    input: env.SUBZERO_PRICE_INPUT,
    cachedInput: env.SUBZERO_PRICE_CACHED_INPUT ?? env.SUBZERO_PRICE_INPUT,
    output: env.SUBZERO_PRICE_OUTPUT,
    ...(env.SUBZERO_PRICE_CACHE_WRITE === undefined ? {} : { cacheWrite: env.SUBZERO_PRICE_CACHE_WRITE }),
  };
}

export function parseEnvConfig(env: NodeJS.ProcessEnv): EnvConfig {
  const parsed = EnvConfigSchema.safeParse(env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const key = issue?.path.join(".") ?? "environment";
    throw new ModelCallError(`Invalid Subzero environment configuration (${key}): ${issue?.message ?? "invalid value"}`);
  }
  return parsed.data;
}

export function resolveModelConfig(env: EnvConfig, modelOverride?: string): ResolvedModelConfig {
  const model = modelOverride ?? resolveDefaultModel(env, inferProvider(env, modelOverride));
  const provider = inferProvider(env, model);
  const apiBase = resolveApiBase(env, provider);
  const apiKey = resolveApiKey(env, provider);
  const endpoint = buildEndpoint(apiBase, "models");
  if (apiKey === undefined && !isLocalEndpoint(endpoint)) {
    throw new ModelCallError(
      `Missing API key for provider "${provider}". Set SUBZERO_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, or MOONSHOT_API_KEY.`,
    );
  }

  const prices = resolvePrices(env);
  return {
    provider,
    model,
    apiBase,
    ...(apiKey === undefined ? {} : { apiKey }),
    stream: parseBooleanFlag(env.SUBZERO_STREAM, true),
    maxTokens: env.SUBZERO_MAX_TOKENS ?? DEFAULT_MAX_TOKENS,
    maxRetries: env.SUBZERO_MAX_RETRIES ?? DEFAULT_MAX_RETRIES,
    retryBaseMs: env.SUBZERO_RETRY_BASE_MS ?? DEFAULT_RETRY_BASE_MS,
    streamIdleTimeoutMs: env.SUBZERO_STREAM_IDLE_TIMEOUT_MS ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    maxConcurrency: env.SUBZERO_MAX_CONCURRENCY ?? DEFAULT_MAX_CONCURRENCY,
    ...(env.SUBZERO_CONTEXT_WINDOW === undefined ? {} : { contextWindow: env.SUBZERO_CONTEXT_WINDOW }),
    ...(env.SUBZERO_REASONING_EFFORT === undefined ? {} : { reasoningEffort: env.SUBZERO_REASONING_EFFORT }),
    ...(prices === undefined ? {} : { prices }),
  };
}

export function buildEndpoint(apiBase: string, resource: string): string {
  const url = new URL(apiBase);
  const basePath = url.pathname.replace(/\/+$/, "");
  const prefix = basePath.length === 0 ? "/v1" : basePath;
  url.pathname = `${prefix}/${resource.replace(/^\/+/, "")}`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function isLocalEndpoint(endpoint: string): boolean {
  const hostname = new URL(endpoint).hostname;
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}
