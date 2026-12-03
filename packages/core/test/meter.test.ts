import { describe, expect, it } from "vitest";
import { addUsage, computeCostUsd, emptyUsage, estimateTokensAfterEdit, estimateTranscriptTokens, formatMeter } from "../src/index.js";

describe("formatMeter", () => {
  it("formats the FreeHand status line with thousands separators, cost, and elapsed minutes", () => {
    const line = formatMeter({
      turn: 12,
      contextTokens: 48_720,
      inputTokens: 312_400,
      cachedInputTokens: 280_100,
      outputTokens: 8_204,
      costUsd: 1.24,
      elapsedMs: 252_000,
      contextEdits: 0,
      tokensSinceLastEdit: 0,
    });
    expect(line).toBe(
      "[harness] turn 12 | context 48,720 tokens | total in 312,400 (cached 280,100) out 8,204 | $1.24 | 4.2 min elapsed",
    );
  });

  it("includes context window and omits unknown cost", () => {
    const line = formatMeter({
      turn: 1,
      contextTokens: 1_200,
      contextWindow: 200_000,
      inputTokens: 1_200,
      cachedInputTokens: 0,
      outputTokens: 80,
      elapsedMs: 6_000,
      contextEdits: 0,
      tokensSinceLastEdit: 0,
    });
    expect(line).toBe(
      "[harness] turn 1 | context 1,200 / 200,000 tokens | total in 1,200 (cached 0) out 80 | 0.1 min elapsed",
    );
  });

  it("appends context-edit growth info when edits occurred", () => {
    const line = formatMeter({
      turn: 5,
      contextTokens: 9_000,
      inputTokens: 60_000,
      cachedInputTokens: 50_000,
      outputTokens: 1_000,
      costUsd: 0.5,
      elapsedMs: 60_000,
      contextEdits: 2,
      tokensSinceLastEdit: 1_500,
    });
    expect(line).toContain("context edits 2");
    expect(line).toContain("1,500");
  });
});

describe("usage and cost helpers", () => {
  it("accumulates token usage and cost across turns", () => {
    const total = addUsage(
      { inputTokens: 100, cachedInputTokens: 40, cacheWriteTokens: 10, outputTokens: 20, costUsd: 0.01 },
      { inputTokens: 200, cachedInputTokens: 50, cacheWriteTokens: 0, outputTokens: 30, costUsd: 0.02 },
    );
    expect(total).toEqual({
      inputTokens: 300,
      cachedInputTokens: 90,
      cacheWriteTokens: 10,
      outputTokens: 50,
      costUsd: 0.03,
    });
    expect(addUsage(emptyUsage(), emptyUsage()).costUsd).toBeUndefined();
  });

  it("prices uncached input, cached input, cache writes, and output without double-counting cached tokens", () => {
    const cost = computeCostUsd(
      { inputTokens: 1_000_000, cachedInputTokens: 400_000, cacheWriteTokens: 100_000, outputTokens: 200_000 },
      { input: 5, cachedInput: 0.5, cacheWrite: 6.25, output: 25 },
    );
    const expected = (500_000 * 5 + 400_000 * 0.5 + 100_000 * 6.25 + 200_000 * 25) / 1_000_000;
    expect(cost).toBeCloseTo(expected, 10);
  });

  it("estimates transcript tokens including image parts", () => {
    const textOnly = estimateTranscriptTokens([{ type: "message", role: "user", content: "a".repeat(400) }]);
    const withImage = estimateTranscriptTokens([
      {
        type: "message",
        role: "user",
        content: [
          { type: "text", text: "a".repeat(400) },
          { type: "image", mimeType: "image/png", dataBase64: "AAAA" },
        ],
      },
    ]);
    expect(textOnly).toBe(100);
    expect(withImage).toBeGreaterThan(textOnly + 500);
  });

  it("scales post-edit token estimates from real API context usage", () => {
    const before = [{ type: "message", role: "user", content: "x".repeat(4_000) }] as const;
    const after = [{ type: "message", role: "user", content: "x".repeat(400) }] as const;
    expect(estimateTokensAfterEdit(10_000, before, after)).toBe(1_000);
    expect(estimateTokensAfterEdit(0, before, after)).toBe(100);
  });
});
