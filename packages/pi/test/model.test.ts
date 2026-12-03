import type { Api, Model } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { resolveChildModel, type PiModelRegistry } from "../src/model.js";

function makeModel(provider: string, id: string): Model<Api> {
  return {
    provider,
    id,
    name: id,
    api: "openai-completions",
    baseUrl: "https://example.test",
    reasoning: true,
    input: ["text"],
    cost: { input: 1, output: 2, cacheRead: 0.5, cacheWrite: 1 },
    contextWindow: 128_000,
    maxTokens: 8_192,
  };
}

function makeRegistry(models: readonly Model<Api>[], authenticated: readonly string[]): PiModelRegistry {
  const authSet = new Set(authenticated);
  return {
    getAll: () => [...models],
    getAvailable: () => models.filter((model) => authSet.has(model.provider)),
    find: (provider, modelId) => models.find((model) => model.provider === provider && model.id === modelId),
    hasConfiguredAuth: (model) => authSet.has(model.provider),
    streamSimple: () => {
      throw new Error("not used in resolveChildModel tests");
    },
  };
}

describe("resolveChildModel", () => {
  const anthropic = makeModel("anthropic", "claude-opus-5-5");
  const copilot = makeModel("github-copilot", "claude-opus-5-5");
  const openai = makeModel("openai", "gpt-6-astra");

  it("inherits the parent session model when no spec is given", () => {
    const registry = makeRegistry([anthropic, openai], ["anthropic", "openai"]);
    expect(resolveChildModel(registry, openai).model).toBe(openai);
  });

  it("falls back to the first authenticated model when no parent model exists", () => {
    const registry = makeRegistry([anthropic, openai], ["openai"]);
    expect(resolveChildModel(registry, undefined).model).toBe(openai);
  });

  it("resolves bare ids to the single authenticated provider and parses :thinking suffixes", () => {
    const registry = makeRegistry([anthropic, copilot, openai], ["anthropic", "openai"]);
    const resolved = resolveChildModel(registry, undefined, "claude-opus-5-5:high");
    expect(resolved.model).toBe(anthropic);
    expect(resolved.thinking).toBe("high");
  });

  it("rejects bare ids that are ambiguous across multiple authenticated providers", () => {
    const registry = makeRegistry([anthropic, copilot], ["anthropic", "github-copilot"]);
    expect(() => resolveChildModel(registry, undefined, "claude-opus-5-5")).toThrow(/ambiguous across authenticated/);
  });

  it("resolves explicit provider/id and keeps colons in non-thinking model suffixes", () => {
    const routerModel = makeModel("openrouter", "qwen/qwen3-coder:exacto");
    const registry = makeRegistry([routerModel], ["openrouter"]);
    expect(resolveChildModel(registry, undefined, "openrouter/qwen/qwen3-coder:exacto").model).toBe(routerModel);
  });

  it("builds a custom model id for a known authenticated provider", () => {
    const registry = makeRegistry([openai], ["openai"]);
    const resolved = resolveChildModel(registry, undefined, "openai/gpt-6-custom:low");
    expect(resolved.model.id).toBe("gpt-6-custom");
    expect(resolved.model.provider).toBe("openai");
    expect(resolved.thinking).toBe("low");
  });

  it("rejects unauthenticated providers", () => {
    const registry = makeRegistry([anthropic], []);
    expect(() => resolveChildModel(registry, undefined, "anthropic/claude-opus-5-5")).toThrow(
      /No credentials configured/,
    );
  });
});
