import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { decidePolicy, runSubzero } from "../src/index.js";
import { createFakeHost, createTempDir, removeTempDir, textResponse } from "./helpers.js";

describe("decidePolicy", () => {
  it("enables frontier models in auto mode", () => {
    const frontier = [
      "gpt-6-astra",
      "gpt-6-pro",
      "claude-opus-5-5",
      "claude-fable-5-2",
      "gemini-4-carbon",
      "deepseek-v4-pro",
      "deepseek-reasoner",
      "kimi-k3",
      "kimi-k3.1-pro",
      "coding-model-pro",
      "coding-model-1207",
      "kimi-k2.5",
    ];
    for (const model of frontier) {
      expect(decidePolicy({ provider: "test", model })).toEqual({ use: true, reason: "frontier_model" });
    }
  });

  it("disables lower-tier models in auto mode", () => {
    const lower = [
      "gpt-6-sol",
      "claude-sonnet-5-5",
      "deepseek-v4.1-flash",
      "deepseek-v4-flash",
      "kimi-k2.7-code",
    ];
    for (const model of lower) {
      expect(decidePolicy({ provider: "test", model }, { mode: "auto" })).toEqual({
        use: false,
        reason: "lower_tier_model",
      });
    }
  });

  it("matches dated snapshots and provider-prefixed model ids by family", () => {
    expect(decidePolicy({ provider: "anthropic", model: "claude-sonnet-5-5-20261015" }).use).toBe(false);
    expect(decidePolicy({ provider: "openai", model: "openai/gpt-6-astra-2026-12-01" }).use).toBe(true);
    expect(decidePolicy({ provider: "deepseek", model: "deepseek/deepseek-v4-pro-0928" }).use).toBe(true);
    expect(decidePolicy({ provider: "moonshot", model: "kimi-k3.1-pro-20261201" }).use).toBe(true);
    expect(decidePolicy({ provider: "test", model: "vendor/coding-model-pro-1124" }).use).toBe(true);
  });

  it("defaults unknown models to enabled with unknown_model_default", () => {
    expect(decidePolicy({ provider: "test", model: "brand-new-model-1" }, { mode: "auto" })).toEqual({
      use: true,
      reason: "unknown_model_default",
    });
  });

  it("honors always and never modes over model tiers", () => {
    expect(decidePolicy({ provider: "test", model: "gpt-6-sol" }, { mode: "always" })).toEqual({
      use: true,
      reason: "policy_always",
    });
    expect(decidePolicy({ provider: "test", model: "gpt-6-astra" }, { mode: "never" })).toEqual({
      use: false,
      reason: "policy_never",
    });
  });

  it("honors allow and deny lists with family matching", () => {
    expect(
      decidePolicy(
        { provider: "test", model: "gpt-6-sol-20261101" },
        { mode: "auto", allowedModels: ["gpt-6-sol"] },
      ),
    ).toEqual({ use: true, reason: "allowed_model" });

    expect(
      decidePolicy(
        { provider: "test", model: "claude-opus-5-5-20261001" },
        { mode: "auto", deniedModels: ["claude-opus-5-5"] },
      ),
    ).toEqual({ use: false, reason: "denied_model" });

    expect(
      decidePolicy(
        { provider: "test", model: "mystery-model" },
        { mode: "auto", deniedModels: ["mystery"] },
      ),
    ).toEqual({ use: false, reason: "denied_model" });
  });
});

describe("runSubzero policy gating", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("returns bypassed_policy without calling the model or writing files when disabled", async () => {
    const sessionDir = createTempDir("subzero-policy-");
    tempDirs.push(sessionDir);
    let calls = 0;
    const host = createFakeHost({
      route: { provider: "deepseek", model: "deepseek-v4.1-flash" },
      callModel: () => {
        calls += 1;
        return textResponse("should not run");
      },
    });

    const result = await runSubzero({
      host,
      config: { workdir: sessionDir, sessionDir, policy: { mode: "auto" } },
      task: "do work",
    });

    expect(result.status).toBe("bypassed_policy");
    expect(result.summary).toContain("lower_tier_model");
    expect(result.usage.turns).toBe(0);
    expect(calls).toBe(0);
    expect(existsSync(result.transcriptPath)).toBe(false);
  });

  it("matches extended frontier and lower-tier families across colon and underscore boundaries", () => {
    expect(decidePolicy({ provider: "openai", model: "gpt-6.2-astra" })).toEqual({ use: true, reason: "frontier_model" });
    expect(decidePolicy({ provider: "google", model: "gemini-4-neon" })).toEqual({ use: true, reason: "frontier_model" });
    expect(decidePolicy({ provider: "deepseek", model: "deepseek:deepseek-v4.1-flash" })).toEqual({
      use: false,
      reason: "lower_tier_model",
    });
    expect(decidePolicy({ provider: "openai", model: "gpt-6.2-sol_2026" })).toEqual({
      use: false,
      reason: "lower_tier_model",
    });
  });
});
