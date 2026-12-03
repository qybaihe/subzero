import { afterEach, describe, expect, it } from "vitest";
import { parseReasoningEffortId } from "../src/ids.js";
import { resolveChildRoute } from "../src/route.js";
import { createTestHarness } from "./helpers.js";
import type { TestHarness } from "./helpers.js";

describe("resolveChildRoute", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  it("inherits the parent creation options before the first request header", async () => {
    harness = await createTestHarness();
    const parent = harness.makeParent(undefined, {
      provider: "test-provider",
      model: "deepseek-reasoner",
      reasoningEffort: parseReasoningEffortId("medium"),
      maxTokens: 2048,
    });
    const resolved = resolveChildRoute(parent);
    expect(resolved.route).toEqual({
      provider: "test-provider",
      model: "deepseek-reasoner",
      reasoningEffort: "medium",
    });
    expect(resolved.reasoningEffort).toBe("medium");
    expect(resolved.maxTokens).toBe(2048);
  });

  it("prefers the parent session's latest request header over creation options", async () => {
    harness = await createTestHarness();
    expect(resolveChildRoute(harness.parent).route).toEqual({
      provider: "test-provider",
      model: "claude-opus-4-8",
      reasoningEffort: "high",
    });
    expect(resolveChildRoute(harness.parent).maxTokens).toBe(4096);
  });

  it("applies agentOptions overrides and clears inherited effort when the route changes", async () => {
    harness = await createTestHarness();
    const changed = resolveChildRoute(harness.parent, {
      provider: "test-provider",
      model: "gpt-6-astra",
      maxTokens: 8192,
    });
    expect(changed.route).toEqual({ provider: "test-provider", model: "gpt-6-astra" });
    expect(changed.reasoningEffort).toBeUndefined();
    expect(changed.maxTokens).toBe(8192);

    const explicit = resolveChildRoute(harness.parent, {
      provider: "test-provider",
      model: "gpt-6-astra",
      reasoningEffort: parseReasoningEffortId("xhigh"),
    });
    expect(explicit.route.reasoningEffort).toBe("xhigh");
    expect(explicit.reasoningEffort).toBe("xhigh");
  });

  it("preserves opaque DSH reasoning efforts for the LLM call without mislabeling core metadata", async () => {
    harness = await createTestHarness();
    const off = resolveChildRoute(harness.parent, {
      reasoningEffort: parseReasoningEffortId("off"),
    });
    expect(off.reasoningEffort).toBe("off");
    expect(off.route.reasoningEffort).toBeUndefined();
  });

  it("throws when neither agentOptions nor the parent names a provider and model", async () => {
    harness = await createTestHarness();
    const blank = harness.makeParent(undefined, {});
    expect(() => resolveChildRoute(blank)).toThrow(/cannot resolve child model route/);
  });
});
