import { ModelCallError } from "@subzero/core";
import { describe, expect, it } from "vitest";
import { buildEndpoint, parseEnvConfig, resolveModelConfig } from "../src/index.js";

describe("config", () => {
  it("builds endpoints for root, /v1, and custom subpath bases", () => {
    expect(buildEndpoint("https://api.openai.com/v1", "chat/completions")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(buildEndpoint("https://api.openai.com/v1/", "responses")).toBe(
      "https://api.openai.com/v1/responses",
    );
    expect(buildEndpoint("https://api.anthropic.com", "messages")).toBe(
      "https://api.anthropic.com/v1/messages",
    );
    expect(buildEndpoint("http://127.0.0.1:8080", "chat/completions")).toBe(
      "http://127.0.0.1:8080/v1/chat/completions",
    );
    expect(buildEndpoint("https://proxy.example.com/openai/v1", "responses")).toBe(
      "https://proxy.example.com/openai/v1/responses",
    );
  });

  it("infers anthropic from ANTHROPIC_API_KEY or claude model names", () => {
    const env = parseEnvConfig({ ANTHROPIC_API_KEY: "sk-ant" });
    const config = resolveModelConfig(env);
    expect(config.provider).toBe("anthropic");
    expect(config.model).toBe("claude-sonnet-4-5");
    expect(config.apiBase).toBe("https://api.anthropic.com");
    expect(config.apiKey).toBe("sk-ant");
  });

  it("routes DEEPSEEK_API_KEY and MOONSHOT_API_KEY to their default bases", () => {
    const deepseek = resolveModelConfig(parseEnvConfig({ DEEPSEEK_API_KEY: "sk-ds", SUBZERO_MODEL: "deepseek-chat" }));
    expect(deepseek.provider).toBe("openai-chat");
    expect(deepseek.apiBase).toBe("https://api.deepseek.com/v1");

    const moonshot = resolveModelConfig(parseEnvConfig({ MOONSHOT_API_KEY: "sk-kimi", SUBZERO_MODEL: "kimi-k2" }));
    expect(moonshot.provider).toBe("openai-chat");
    expect(moonshot.apiBase).toBe("https://api.moonshot.ai/v1");
  });

  it("infers openai-responses for gpt-5/6 models on OpenAI and honors explicit provider", () => {
    const responses = resolveModelConfig(
      parseEnvConfig({ OPENAI_API_KEY: "sk-oai", SUBZERO_MODEL: "gpt-6-astra" }),
    );
    expect(responses.provider).toBe("openai-responses");

    const chat = resolveModelConfig(
      parseEnvConfig({ OPENAI_API_KEY: "sk-oai", SUBZERO_MODEL: "gpt-6-astra", SUBZERO_PROVIDER: "openai-chat" }),
    );
    expect(chat.provider).toBe("openai-chat");
  });

  it("allows missing API keys for local mock servers but rejects remote missing keys", () => {
    const local = resolveModelConfig(
      parseEnvConfig({ SUBZERO_API_BASE: "http://127.0.0.1:9999/v1", SUBZERO_MODEL: "mock" }),
    );
    expect(local.apiKey).toBeUndefined();

    expect(() => resolveModelConfig(parseEnvConfig({ SUBZERO_MODEL: "gpt-4o" }))).toThrow(ModelCallError);
  });

  it("parses pricing, context window, and stream flags", () => {
    const config = resolveModelConfig(
      parseEnvConfig({
        SUBZERO_API_BASE: "http://localhost:1234/v1",
        SUBZERO_STREAM: "false",
        SUBZERO_CONTEXT_WINDOW: "200000",
        SUBZERO_PRICE_INPUT: "2.5",
        SUBZERO_PRICE_OUTPUT: "10",
      }),
    );
    expect(config.stream).toBe(false);
    expect(config.contextWindow).toBe(200_000);
    expect(config.prices).toEqual({ input: 2.5, cachedInput: 2.5, output: 10 });
  });
});
