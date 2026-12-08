import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import type { ModelPrices, SubzeroPolicy } from "@subzero/core";
import { parseEnvConfig, type ResolvedModelConfig as McpResolvedModelConfig } from "@subzero/mcp";

export type Workdir = string & { readonly __brand: "Workdir" };
export type ApiKey = string & { readonly __brand: "ApiKey" };
export type ProviderKind = "openai" | "anthropic";

export interface ModelProviderEntry {
  readonly id: string;
  readonly name?: string;
  readonly baseUrl?: string;
  readonly envKey?: string;
  readonly wireApi?: string;
}

export interface CodexFileConfig {
  readonly model?: string;
  readonly modelProvider?: string;
  readonly providers: ReadonlyMap<string, ModelProviderEntry>;
}

export interface ResolvedModelConfig {
  readonly mcp: McpResolvedModelConfig;
  readonly kind: ProviderKind;
  readonly baseUrl: string;
  readonly apiKey?: ApiKey;
  readonly checkedEnvVars: readonly string[];
  readonly requiresApiKey: boolean;
  readonly policy: SubzeroPolicy;
}

const MAX_CONFIG_BYTES = 262_144;
const ENV_VAR_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com";
const DEFAULT_MODEL = "gpt-6-astra";

export function parseWorkdir(raw: string): Workdir {
  const absolute = resolve(raw);
  let canonical: string;
  try {
    canonical = realpathSync(absolute);
  } catch {
    throw new Error(`workdir does not exist or is not accessible: ${absolute}`);
  }
  if (!statSync(canonical).isDirectory()) {
    throw new Error(`workdir is not a directory: ${canonical}`);
  }
  return WorkdirSchema.parse(canonical);
}

function isWorkdir(value: string): value is Workdir {
  return isAbsolute(value);
}

function isApiKey(value: string): value is ApiKey {
  return value.trim().length > 0;
}

const WorkdirSchema = z.string().refine(isWorkdir);
const ApiKeySchema = z.string().trim().refine(isApiKey);

export function parseApiKey(raw: string | undefined): ApiKey | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = ApiKeySchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | undefined;
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charAt(index);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote === '"' && char === "\\") {
      escaped = true;
      continue;
    }
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "#") {
      return line.slice(0, index);
    }
  }
  return line;
}

function parseTomlKey(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return trimmed;
  }
  return parseTomlString(trimmed);
}

function parseTomlString(raw: string): string | undefined {
  if (raw.length < 2) {
    return undefined;
  }
  const quote = raw.charAt(0);
  if ((quote !== '"' && quote !== "'") || raw.charAt(raw.length - 1) !== quote) {
    return undefined;
  }
  const inner = raw.slice(1, -1);
  if (quote === "'") {
    return inner.includes("'") ? undefined : inner;
  }
  let result = "";
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner.charAt(index);
    if (char !== "\\") {
      if (char === '"') {
        return undefined;
      }
      result += char;
      continue;
    }
    index += 1;
    const escape = inner.charAt(index);
    switch (escape) {
      case "b":
        result += "\b";
        break;
      case "t":
        result += "\t";
        break;
      case "n":
        result += "\n";
        break;
      case "f":
        result += "\f";
        break;
      case "r":
        result += "\r";
        break;
      case '"':
        result += '"';
        break;
      case "\\":
        result += "\\";
        break;
      case "u": {
        const hex = inner.slice(index + 1, index + 5);
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) {
          return undefined;
        }
        result += String.fromCharCode(Number.parseInt(hex, 16));
        index += 4;
        break;
      }
      default:
        return undefined;
    }
  }
  return result;
}

function findUnquotedEquals(line: string): number {
  let quote: '"' | "'" | undefined;
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charAt(index);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote === '"' && char === "\\") {
      escaped = true;
      continue;
    }
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "=") {
      return index;
    }
  }
  return -1;
}

function parseTomlSection(raw: string): string[] | undefined {
  const parts: string[] = [];
  let index = 0;
  while (index < raw.length) {
    while (index < raw.length && /\s/.test(raw.charAt(index))) {
      index += 1;
    }
    if (index >= raw.length) {
      return parts.length > 0 ? parts : undefined;
    }
    const start = index;
    const quote = raw.charAt(index);
    if (quote === '"' || quote === "'") {
      index += 1;
      let escaped = false;
      while (index < raw.length) {
        const char = raw.charAt(index);
        if (escaped) {
          escaped = false;
        } else if (quote === '"' && char === "\\") {
          escaped = true;
        } else if (char === quote) {
          break;
        }
        index += 1;
      }
      if (index >= raw.length) {
        return undefined;
      }
      index += 1;
    } else {
      while (index < raw.length && raw.charAt(index) !== "." && !/\s/.test(raw.charAt(index))) {
        index += 1;
      }
    }
    const part = parseTomlKey(raw.slice(start, index));
    if (part === undefined || part.length === 0) {
      return undefined;
    }
    parts.push(part);
    while (index < raw.length && /\s/.test(raw.charAt(index))) {
      index += 1;
    }
    if (index >= raw.length) {
      return parts;
    }
    if (raw.charAt(index) !== ".") {
      return undefined;
    }
    index += 1;
  }
  return parts;
}

export function parseCodexConfigToml(rawToml: string): CodexFileConfig {
  const text = rawToml.length > MAX_CONFIG_BYTES ? rawToml.slice(0, MAX_CONFIG_BYTES) : rawToml;
  let section: readonly string[] = [];
  let model: string | undefined;
  let modelProvider: string | undefined;
  const providers = new Map<string, ModelProviderEntry>();
  const providerFields = new Map<string, { name?: string; baseUrl?: string; envKey?: string; wireApi?: string }>();

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (line.length === 0) {
      continue;
    }
    if (line.startsWith("[[") && line.endsWith("]]")) {
      section = parseTomlSection(line.slice(2, -2)) ?? ["\0invalid"];
      continue;
    }
    if (line.startsWith("[") && line.endsWith("]")) {
      section = parseTomlSection(line.slice(1, -1)) ?? ["\0invalid"];
      continue;
    }
    const equals = findUnquotedEquals(line);
    if (equals < 0) {
      continue;
    }
    const key = parseTomlKey(line.slice(0, equals));
    const value = parseTomlString(line.slice(equals + 1).trim());
    if (key === undefined || value === undefined) {
      continue;
    }
    if (section.length === 0) {
      if (key === "model") {
        model = value;
      } else if (key === "model_provider") {
        modelProvider = value;
      }
      continue;
    }
    if (section[0] !== "model_providers" || section.length !== 2) {
      continue;
    }
    const providerId = section[1];
    if (providerId === undefined) {
      continue;
    }
    const fields = providerFields.get(providerId) ?? {};
    if (key === "name") {
      fields.name = value;
    } else if (key === "base_url") {
      fields.baseUrl = value;
    } else if (key === "env_key") {
      fields.envKey = value;
    } else if (key === "wire_api") {
      fields.wireApi = value;
    }
    providerFields.set(providerId, fields);
  }

  for (const [id, fields] of providerFields) {
    providers.set(id, { id, ...fields });
  }
  return {
    ...(model === undefined ? {} : { model }),
    ...(modelProvider === undefined ? {} : { modelProvider }),
    providers,
  };
}

export function loadCodexFileConfig(env: NodeJS.ProcessEnv = process.env): CodexFileConfig {
  const codexHome = env.CODEX_HOME?.trim() || join(homedir(), ".codex");
  try {
    return parseCodexConfigToml(readFileSync(join(codexHome, "config.toml"), "utf8"));
  } catch {
    return { providers: new Map() };
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

type ModelSelection =
  | { readonly explicit: true; readonly provider: ProviderKind; readonly model: string }
  | { readonly explicit: false; readonly model: string };

function splitProviderPrefix(model: string): ModelSelection {
  const slash = model.indexOf("/");
  if (slash <= 0 || slash === model.length - 1) {
    return { explicit: false, model };
  }
  const prefix = model.slice(0, slash);
  if (prefix === "openai" || prefix === "anthropic") {
    return { explicit: true, provider: prefix, model: model.slice(slash + 1) };
  }
  return { explicit: false, model };
}

function matchesProvider(entry: ModelProviderEntry, kind: ProviderKind): boolean {
  if (entry.id.toLowerCase() === kind) {
    return true;
  }
  const haystack = `${entry.name ?? ""} ${entry.baseUrl ?? ""}`.toLowerCase();
  return kind === "anthropic" ? haystack.includes("anthropic") : haystack.includes("openai");
}

function selectProvider(
  kind: ProviderKind,
  explicitId: string | undefined,
  fileConfig: CodexFileConfig,
): ModelProviderEntry | undefined {
  if (explicitId !== undefined) {
    const direct = fileConfig.providers.get(explicitId);
    if (direct !== undefined) {
      return direct;
    }
  }
  const activeId = fileConfig.modelProvider;
  if (activeId !== undefined) {
    const active = fileConfig.providers.get(activeId);
    if (active !== undefined && matchesProvider(active, kind)) {
      return active;
    }
  }
  for (const entry of fileConfig.providers.values()) {
    if (matchesProvider(entry, kind)) {
      return entry;
    }
  }
  return undefined;
}

function resolveApiKey(
  kind: ProviderKind,
  entry: ModelProviderEntry | undefined,
  fileConfig: CodexFileConfig,
  env: NodeJS.ProcessEnv,
): { apiKey?: ApiKey; checkedEnvVars: readonly string[] } {
  const providerEnvName = kind === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
  const direct = parseApiKey(env.SUBZERO_API_KEY) ?? parseApiKey(env[providerEnvName]);
  if (direct !== undefined) {
    return { apiKey: direct, checkedEnvVars: ["SUBZERO_API_KEY", providerEnvName] };
  }
  const candidates = [
    ...new Set([
      entry?.envKey,
      ...[...fileConfig.providers.values()].filter((p) => matchesProvider(p, kind)).map((p) => p.envKey),
    ]),
  ].filter((name): name is string => name !== undefined && ENV_VAR_NAME_PATTERN.test(name));
  const checkedEnvVars = ["SUBZERO_API_KEY", providerEnvName, ...candidates];
  for (const candidate of candidates) {
    const resolved = parseApiKey(env[candidate]);
    if (resolved !== undefined) {
      return { apiKey: resolved, checkedEnvVars };
    }
  }
  return { checkedEnvVars };
}

function resolvePolicyMode(env: NodeJS.ProcessEnv): SubzeroPolicy {
  switch (env.SUBZERO_POLICY?.trim().toLowerCase()) {
    case "always":
      return { mode: "always" };
    case "never":
      return { mode: "never" };
    default:
      return { mode: "auto" };
  }
}

function resolveMcpProvider(
  kind: ProviderKind,
  entry: ModelProviderEntry | undefined,
  env: NodeJS.ProcessEnv,
): McpResolvedModelConfig["provider"] {
  switch (env.SUBZERO_PROVIDER?.trim().toLowerCase()) {
    case "anthropic":
      return "anthropic";
    case "openai-chat":
    case "chat":
      return "openai-chat";
    case "openai":
    case "openai-responses":
    case "responses":
      return "openai-responses";
    default:
      break;
  }
  if (kind === "anthropic") {
    return "anthropic";
  }
  return entry?.wireApi?.trim().toLowerCase() === "chat" ? "openai-chat" : "openai-responses";
}

const PriceSchema = z.coerce.number().finite().nonnegative();

function parsePrice(raw: string | undefined, name: string): number | undefined {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return undefined;
  }
  const parsed = PriceSchema.safeParse(trimmed);
  if (!parsed.success) {
    throw new Error(`${name} must be a non-negative number (USD per 1M tokens)`);
  }
  return parsed.data;
}

function resolvePrices(env: NodeJS.ProcessEnv): ModelPrices | undefined {
  const input = parsePrice(env.SUBZERO_PRICE_INPUT, "SUBZERO_PRICE_INPUT");
  const output = parsePrice(env.SUBZERO_PRICE_OUTPUT, "SUBZERO_PRICE_OUTPUT");
  const cachedInput = parsePrice(env.SUBZERO_PRICE_CACHED_INPUT, "SUBZERO_PRICE_CACHED_INPUT");
  const cacheWrite = parsePrice(env.SUBZERO_PRICE_CACHE_WRITE, "SUBZERO_PRICE_CACHE_WRITE");
  if (input === undefined || output === undefined) {
    return undefined;
  }
  return {
    input,
    cachedInput: cachedInput ?? input,
    ...(cacheWrite === undefined ? {} : { cacheWrite }),
    output,
  };
}

export function resolveModelConfig(options: {
  readonly modelOverride?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fileConfig?: CodexFileConfig;
}): ResolvedModelConfig {
  const env = options.env ?? process.env;
  const fileConfig = options.fileConfig ?? loadCodexFileConfig(env);
  const requested = nonEmpty(options.modelOverride) ?? nonEmpty(env.SUBZERO_MODEL) ?? nonEmpty(fileConfig.model) ?? DEFAULT_MODEL;
  const prefixed = splitProviderPrefix(requested);
  const explicitProvider = prefixed.explicit ? prefixed.provider : undefined;
  const model = prefixed.model;
  const activeEntry = fileConfig.modelProvider === undefined ? undefined : fileConfig.providers.get(fileConfig.modelProvider);
  const inferredKind: ProviderKind =
    explicitProvider ??
    (activeEntry !== undefined && matchesProvider(activeEntry, "anthropic") && !matchesProvider(activeEntry, "openai")
      ? "anthropic"
      : model.toLowerCase().startsWith("claude")
        ? "anthropic"
        : "openai");
  const entry = selectProvider(inferredKind, explicitProvider ?? fileConfig.modelProvider, fileConfig);
  const defaultBaseUrl = inferredKind === "anthropic" ? DEFAULT_ANTHROPIC_BASE_URL : DEFAULT_OPENAI_BASE_URL;
  const envBaseUrl =
    nonEmpty(env.SUBZERO_API_BASE) ??
    nonEmpty(env.SUBZERO_BASE_URL) ??
    nonEmpty(inferredKind === "anthropic" ? env.ANTHROPIC_BASE_URL : env.OPENAI_BASE_URL);
  const baseUrl = (envBaseUrl ?? nonEmpty(entry?.baseUrl) ?? defaultBaseUrl).replace(/\/+$/, "");
  const { apiKey, checkedEnvVars } = resolveApiKey(inferredKind, entry, fileConfig, env);
  const requiresApiKey = entry === undefined || entry.envKey !== undefined;
  const provider = resolveMcpProvider(inferredKind, entry, env);
  const prices = resolvePrices(env);
  const contextWindow = inferredKind === "anthropic" ? 200_000 : undefined;
  const mcpEnv = parseEnvConfig(env);
  return {
    mcp: {
      provider,
      model,
      apiBase: baseUrl,
      stream: true,
      maxTokens: 16_384,
      ...(mcpEnv.SUBZERO_MAX_RETRIES === undefined ? {} : { maxRetries: mcpEnv.SUBZERO_MAX_RETRIES }),
      ...(mcpEnv.SUBZERO_RETRY_BASE_MS === undefined ? {} : { retryBaseMs: mcpEnv.SUBZERO_RETRY_BASE_MS }),
      ...(mcpEnv.SUBZERO_STREAM_IDLE_TIMEOUT_MS === undefined
        ? {}
        : { streamIdleTimeoutMs: mcpEnv.SUBZERO_STREAM_IDLE_TIMEOUT_MS }),
      ...(mcpEnv.SUBZERO_MAX_CONCURRENCY === undefined
        ? {}
        : { maxConcurrency: mcpEnv.SUBZERO_MAX_CONCURRENCY }),
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(apiKey === undefined ? {} : { apiKey }),
      ...(prices === undefined ? {} : { prices }),
    },
    kind: inferredKind,
    baseUrl,
    ...(apiKey === undefined ? {} : { apiKey }),
    checkedEnvVars,
    requiresApiKey,
    policy: resolvePolicyMode(env),
  };
}
