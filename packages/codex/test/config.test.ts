import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadCodexFileConfig, parseCodexConfigToml, parseWorkdir, resolveModelConfig } from "../src/config.js";
import { makeTempDir, removeTempDir } from "./helpers.js";

describe("Codex config and credential resolution", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("parses [model_providers] tables from config.toml while ignoring comments and malformed lines", () => {
    const parsed = parseCodexConfigToml(`
# top-level comment
model = "gpt-5.1" # inline comment
model_provider = 'openai'

[model_providers.openai]
name = "OpenAI"
base_url = "https://api.openai.com/v1"
env_key = "OPENAI_API_KEY"
wire_api = "responses"
startup_timeout_sec = 10
broken line without equals
bad_string = "unterminated

[model_providers."my-anthropic"]
name = "Anthropic #1"
base_url = 'https://api.anthropic.com'
env_key = "CUSTOM_ANTHROPIC_KEY"
`);
    expect(parsed.model).toBe("gpt-5.1");
    expect(parsed.modelProvider).toBe("openai");
    expect(parsed.providers.get("openai")).toEqual({
      id: "openai",
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      envKey: "OPENAI_API_KEY",
      wireApi: "responses",
    });
    expect(parsed.providers.get("my-anthropic")).toEqual({
      id: "my-anthropic",
      name: "Anthropic #1",
      baseUrl: "https://api.anthropic.com",
      envKey: "CUSTOM_ANTHROPIC_KEY",
    });
  });

  it("resolves API keys from SUBZERO_API_KEY, provider env vars, and config.toml env_key", () => {
    const fileConfig = parseCodexConfigToml(`
[model_providers.custom]
name = "OpenAI Compatible"
base_url = "https://llm.example.com/v1"
env_key = "CUSTOM_LLM_KEY"
`);
    const fromToml = resolveModelConfig({
      modelOverride: "gpt-5.1",
      env: { CUSTOM_LLM_KEY: "sk-from-toml" },
      fileConfig,
    });
    expect(fromToml.kind).toBe("openai");
    expect(fromToml.baseUrl).toBe("https://llm.example.com/v1");
    expect(fromToml.apiKey).toBe("sk-from-toml");

    const fromProviderEnv = resolveModelConfig({
      modelOverride: "gpt-5.1",
      env: { OPENAI_API_KEY: "sk-openai", CUSTOM_LLM_KEY: "sk-from-toml" },
      fileConfig,
    });
    expect(fromProviderEnv.apiKey).toBe("sk-openai");

    const fromSubzero = resolveModelConfig({
      modelOverride: "gpt-5.1",
      env: { SUBZERO_API_KEY: "sk-subzero", OPENAI_API_KEY: "sk-openai" },
      fileConfig,
    });
    expect(fromSubzero.apiKey).toBe("sk-subzero");
  });

  it("selects Anthropic Messages API for claude models and anthropic/ prefixes", () => {
    const config = resolveModelConfig({
      modelOverride: "anthropic/claude-sonnet-4-5",
      env: { ANTHROPIC_API_KEY: "sk-ant" },
      fileConfig: { providers: new Map() },
    });
    expect(config.kind).toBe("anthropic");
    expect(config.mcp.model).toBe("claude-sonnet-4-5");
    expect(config.mcp.provider).toBe("anthropic");
    expect(config.baseUrl).toBe("https://api.anthropic.com");
    expect(config.apiKey).toBe("sk-ant");
  });

  it("never reads ChatGPT OAuth tokens or keys from CODEX_HOME/auth.json", () => {
    const codexHome = makeTempDir("subzero-codex-home-");
    tempDirs.push(codexHome);
    mkdirSync(codexHome, { recursive: true });
    writeFileSync(
      join(codexHome, "auth.json"),
      JSON.stringify({ OPENAI_API_KEY: "sk-should-not-be-read", tokens: { access_token: "oauth-token" } }),
    );
    writeFileSync(join(codexHome, "config.toml"), 'model = "gpt-5.1"\n');

    const fileConfig = loadCodexFileConfig({ CODEX_HOME: codexHome });
    const resolved = resolveModelConfig({ env: { CODEX_HOME: codexHome }, fileConfig });
    expect(resolved.apiKey).toBeUndefined();
  });

  it("allows keyless local providers configured in config.toml without env_key", () => {
    const fileConfig = parseCodexConfigToml(`
model = "qwen3-coder"
model_provider = "ollama"

[model_providers.ollama]
name = "Ollama"
base_url = "http://127.0.0.1:11434/v1"
wire_api = "responses"
`);
    const resolved = resolveModelConfig({ env: {}, fileConfig });
    expect(resolved.baseUrl).toBe("http://127.0.0.1:11434/v1");
    expect(resolved.apiKey).toBeUndefined();
    expect(resolved.requiresApiKey).toBe(false);

    const cloud = resolveModelConfig({ env: {}, fileConfig: { providers: new Map() } });
    expect(cloud.requiresApiKey).toBe(true);
  });

  it("validates workdir existence and policy env overrides", () => {
    const workdir = makeTempDir("subzero-workdir-");
    tempDirs.push(workdir);
    expect(parseWorkdir(workdir)).toBe(realpathSync(workdir));
    expect(() => parseWorkdir(join(workdir, "missing"))).toThrow(/does not exist/);
    expect(resolveModelConfig({ env: { SUBZERO_POLICY: "always" } }).policy).toEqual({ mode: "always" });
    expect(resolveModelConfig({ env: { SUBZERO_POLICY: "never" } }).policy).toEqual({ mode: "never" });
    expect(resolveModelConfig({ env: {} }).policy).toEqual({ mode: "auto" });
  });

  it("maps custom wire_api = chat providers to openai-chat instead of openai-responses", () => {
    const fileConfig = parseCodexConfigToml(`
model = "deepseek-reasoner"
model_provider = "deepseek"

[model_providers.deepseek]
name = "DeepSeek"
base_url = "https://api.deepseek.com/v1"
env_key = "CUSTOM_LLM_AUTH"
wire_api = "chat"
`);
    const resolved = resolveModelConfig({
      env: { CUSTOM_LLM_AUTH: "sk-deepseek" },
      fileConfig,
    });
    expect(resolved.mcp.provider).toBe("openai-chat");
    expect(resolved.mcp.apiBase).toBe("https://api.deepseek.com/v1");
    expect(resolved.mcp.apiKey).toBe("sk-deepseek");

    const explicitResponses = resolveModelConfig({
      env: { CUSTOM_LLM_AUTH: "sk-deepseek", SUBZERO_PROVIDER: "openai-responses" },
      fileConfig,
    });
    expect(explicitResponses.mcp.provider).toBe("openai-responses");
  });

  it("honors SUBZERO_PROVIDER=openai-chat and maps SUBZERO_PRICE_* into mcp.prices", () => {
    const resolved = resolveModelConfig({
      modelOverride: "gpt-5.1",
      env: {
        OPENAI_API_KEY: "sk-test",
        SUBZERO_PROVIDER: "openai-chat",
        SUBZERO_PRICE_INPUT: "50",
        SUBZERO_PRICE_CACHED_INPUT: "5",
        SUBZERO_PRICE_CACHE_WRITE: "62.5",
        SUBZERO_PRICE_OUTPUT: "30",
      },
      fileConfig: { providers: new Map() },
    });
    expect(resolved.mcp.provider).toBe("openai-chat");
    expect(resolved.mcp.prices).toEqual({
      input: 50,
      cachedInput: 5,
      cacheWrite: 62.5,
      output: 30,
    });

    const defaults = resolveModelConfig({
      env: {
        OPENAI_API_KEY: "sk-test",
        SUBZERO_PRICE_INPUT: "2",
        SUBZERO_PRICE_OUTPUT: "8",
      },
      fileConfig: { providers: new Map() },
    });
    expect(defaults.mcp.prices).toEqual({ input: 2, cachedInput: 2, output: 8 });

    const incomplete = resolveModelConfig({
      env: { OPENAI_API_KEY: "sk-test", SUBZERO_PRICE_INPUT: "2" },
      fileConfig: { providers: new Map() },
    });
    expect(incomplete.mcp.prices).toBeUndefined();
  });
});
