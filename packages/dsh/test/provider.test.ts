import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LlmError } from "@deepseek-ai/dsh-llm";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { ResolvedSubagentStartRequest } from "@deepseek-ai/dsh-subagent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASH_TOOL_SCHEMA } from "@subzero/core";
import type { SubzeroResult } from "@subzero/core";
import { Config, toSubzeroConfig } from "../src/config.js";
import { parseReasoningEffortId } from "../src/ids.js";
import { SubzeroSubagentProvider, mapStopReason, subzeroResultToSubagentResult } from "../src/provider.js";
import { limitSubagentDiagnostic } from "../src/settlement.js";
import {
  bashChunks,
  createTestHarness,
  fromChunks,
  makeShellRunResult,
  runRealBash,
  textChunks,
} from "./helpers.js";
import type { TestHarness } from "./helpers.js";

function makeRequest(harness: TestHarness, overrides: Partial<ResolvedSubagentStartRequest> = {}): ResolvedSubagentStartRequest {
  return {
    prompt: [{ type: "text", text: "complete the delegated task" }],
    parent: harness.parent,
    signal: new AbortController().signal,
    cwd: harness.workspaceDir,
    label: "delegated task",
    ...overrides,
  };
}

function textOf(blocks: readonly ContentBlock[]): string[] {
  return blocks.flatMap((block) => (block.type === "text" ? [block.text] : []));
}

function extractTranscriptPath(systemPrompt: string | undefined): string {
  const match = /stored at (\S+\/transcript\.json),/.exec(systemPrompt ?? "");
  if (match?.[1] === undefined) {
    throw new Error(`transcript path missing from system prompt: ${systemPrompt ?? ""}`);
  }
  return match[1];
}

describe("SubzeroSubagentProvider", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  it("runs the real @subzero/core loop over ctx.llm and ctx.shell with an isolated transcript and meter output", async () => {
    harness = await createTestHarness({
      shellHandler: runRealBash,
      script: (_options, index) =>
        index === 0
          ? fromChunks(bashChunks([{ callId: "c1", command: "echo subzero-ran", timeout_s: 30 }], {
              inputTokens: 90,
              outputTokens: 15,
              cacheReadTokens: 60,
            }))
          : fromChunks(textChunks("Done: verified subzero-ran", {
              inputTokens: 150,
              outputTokens: 25,
              cacheReadTokens: 120,
            })),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));

    const first = await provider.start(makeRequest(harness));
    const firstResult = await first.result;

    expect(firstResult.stopReason).toBe("completed");
    const firstText = textOf(firstResult.output);
    expect(firstText[0]).toBe("Done: verified subzero-ran");
    expect(firstText[1]).toMatch(
      /^\[harness\] turn 2 \| context 270 \/ 200,000 tokens \| total in 420 \(cached 180\) out 40 \| 0\.0 min elapsed$/,
    );

    const firstCall = harness.adapter.calls[0];
    expect(firstCall?.provider).toBe("test-provider");
    expect(firstCall?.model).toBe("claude-opus-4-8");
    expect(firstCall?.reasoningEffort).toBe("high");
    expect(firstCall?.maxTokens).toBe(4096);
    expect(firstCall?.sessionId).toBe(first.id);
    expect(firstCall?.tools).toEqual([
      {
        name: BASH_TOOL_SCHEMA.name,
        description: BASH_TOOL_SCHEMA.description,
        parameters: BASH_TOOL_SCHEMA.parameters,
      },
    ]);

    const firstTranscript = extractTranscriptPath(firstCall?.system);
    expect(firstTranscript).toBe(join(tmpdir(), "subzero-dsh", first.id, "transcript.json"));
    expect(existsSync(firstTranscript)).toBe(true);

    const secondCallMessages = harness.adapter.calls[1]?.messages ?? [];
    const toolMessage = secondCallMessages.find((message) => message.role === "tool");
    expect(toolMessage?.content).toEqual([
      { type: "text", text: expect.stringMatching(/^subzero-ran\n\[exit 0, \d+\.\ds\]$/) },
    ]);

    const second = await provider.start(makeRequest(harness));
    await second.result;
    const secondTranscript = extractTranscriptPath(harness.adapter.calls[2]?.system);
    expect(secondTranscript).not.toBe(firstTranscript);
    expect(existsSync(secondTranscript)).toBe(true);

    await first.dispose();
    await second.dispose();
  });

  it("passes explicit agentOptions route overrides to ctx.llm.prepareCall", async () => {
    harness = await createTestHarness();
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const run = await provider.start(
      makeRequest(harness, {
        agentOptions: {
          provider: "test-provider",
          model: "gpt-6-astra",
          reasoningEffort: parseReasoningEffortId("low"),
          maxTokens: 1024,
        },
      }),
    );
    await run.result;
    expect(harness.adapter.calls[0]).toMatchObject({
      provider: "test-provider",
      model: "gpt-6-astra",
      reasoningEffort: "low",
      maxTokens: 1024,
    });
    await run.dispose();
  });

  it("rolls back an edited transcript when ctx.llm fails with HTTP 400", async () => {
    let transcriptPath = "";
    let sawEditedTranscript = false;
    harness = await createTestHarness({
      shellHandler: runRealBash,
      script: (options, index) => {
        if (index === 0) {
          transcriptPath = extractTranscriptPath(options.system);
          const command = `printf '%s\\n' '{"items":[{"type":"message","role":"user","content":"bad edit"}]}' > ${JSON.stringify(transcriptPath)}`;
          return fromChunks(bashChunks([{ callId: "edit-1", command }]));
        }
        if (index === 1) {
          const firstUser = options.messages.find((message) => message.role === "user");
          const text = firstUser?.content[0];
          if (text?.type === "text" && text.text === "bad edit") {
            sawEditedTranscript = true;
            throw new LlmError("provider rejected edited transcript", "INVALID_REQUEST", { status: 400 });
          }
        }
        return fromChunks(textChunks("recovered after rollback"));
      },
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const run = await provider.start(makeRequest(harness));
    const result = await run.result;

    expect(sawEditedTranscript).toBe(true);
    expect(harness.adapter.calls).toHaveLength(3);
    expect(result.stopReason).toBe("completed");
    expect(textOf(result.output)[0]).toBe("recovered after rollback");
    expect(readFileSync(transcriptPath, "utf8")).toContain("the API rejected your edited transcript (HTTP 400)");
    await run.dispose();
  });

  it("delegates bypassed_policy to the built-in spawn provider via ctx.subagents.startActivation", async () => {
    harness = await createTestHarness({
      parentHeaders: {
        config: { provider: "test-provider", model: "deepseek-chat" },
      },
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const agentOptions = { provider: "test-provider", model: "deepseek-chat" };
    const run = await provider.start(makeRequest(harness, { agentOptions }));
    const result = await run.result;

    expect(result).toEqual({
      output: [{ type: "text", text: "spawn fallback summary" }],
      stopReason: "completed",
    });
    expect(harness.adapter.calls).toHaveLength(0);
    expect(harness.subagents.activations).toHaveLength(1);
    const activation = harness.subagents.activations[0];
    expect(activation?.provider).toBe("spawn");
    expect(activation?.delivery).toBe("caller");
    expect(activation?.parent).toBe(harness.parent);
    expect(activation?.cwd).toBe(harness.workspaceDir);
    expect(activation?.prompt).toEqual([{ type: "text", text: "complete the delegated task" }]);
    expect(activation?.agentOptions).toEqual(agentOptions);

    await run.dispose();
    expect(harness.subagents.disposedActivations).toBe(1);
  });

  it("settles bypassed_policy as an error when the fallback spawn provider is unavailable", async () => {
    harness = await createTestHarness({
      parentHeaders: {
        config: { provider: "test-provider", model: "deepseek-chat" },
      },
    });
    const originalGet = harness.subagents.getProvider.bind(harness.subagents);
    vi.spyOn(harness.subagents, "getProvider").mockImplementation((name) =>
      name === "spawn" ? undefined : originalGet(name),
    );

    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const run = await provider.start(makeRequest(harness));
    const result = await run.result;
    expect(result.stopReason).toBe("error");
    expect(result.diagnostic).toContain("subzero bypassed for deepseek-chat");
    expect(harness.subagents.activations).toHaveLength(0);
    await run.dispose();
  });

  it("cancels in-flight bash work on dispose and settles result as aborted idempotently", async () => {
    harness = await createTestHarness({
      shellHandler: runRealBash,
      script: () => fromChunks(bashChunks([{ callId: "slow-1", command: "sleep 5", timeout_s: 30 }])),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const run = await provider.start(makeRequest(harness));
    await vi.waitFor(() => {
      expect(harness?.shell.executeCalls.length).toBe(1);
    });

    const firstDispose = run.dispose();
    const secondDispose = run.dispose();
    expect(firstDispose).toBe(secondDispose);
    await Promise.all([firstDispose, secondDispose]);
    const result = await run.result;
    expect(result.stopReason).toBe("aborted");
  }, 10_000);

  it("settles dispose and result promptly even when an LLM stream ignores the abort signal", async () => {
    harness = await createTestHarness({
      script: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise<IteratorResult<never>>(() => undefined),
        }),
      }),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const run = await provider.start(makeRequest(harness));
    await vi.waitFor(() => {
      expect(harness?.adapter.calls.length).toBe(1);
    });

    await run.dispose();
    const result = await run.result;
    expect(result.stopReason).toBe("aborted");
  });

  it("cancels the child when the caller signal aborts after publication", async () => {
    harness = await createTestHarness({
      shellHandler: runRealBash,
      script: () => fromChunks(bashChunks([{ callId: "slow-2", command: "sleep 5", timeout_s: 30 }])),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
    const controller = new AbortController();
    const run = await provider.start(makeRequest(harness, { signal: controller.signal }));
    await vi.waitFor(() => {
      expect(harness?.shell.executeCalls.length).toBe(1);
    });
    controller.abort();
    const result = await run.result;
    expect(result.stopReason).toBe("aborted");
    await run.dispose();
  }, 10_000);

  it("maps max_turns to a merge-extended stop reason with diagnostic and meter output", async () => {
    harness = await createTestHarness({
      shellHandler: () => makeShellRunResult({ stdout: { text: "ok", truncated: false } }),
      script: (_options, index) => fromChunks(bashChunks([{ callId: `loop-${index}`, command: "true" }])),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({ maxTurns: 2 }));
    const run = await provider.start(makeRequest(harness));
    const result = await run.result;

    expect(result.stopReason).toBe("max_turns");
    expect(result.diagnostic).toBe("max_turns=2 reached");
    const texts = textOf(result.output);
    expect(texts[0]).toBe("max_turns=2 reached");
    expect(texts[1]).toContain("[harness] turn 2 |");
    await run.dispose();
  });

  it("maps max_duration with diagnostic output when maxDurationS is exceeded", async () => {
    harness = await createTestHarness({
      shellHandler: runRealBash,
      script: (_options, index) =>
        fromChunks(bashChunks([{ callId: `slow-${index}`, command: "sleep 5", timeout_s: 30 }])),
    });
    const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({ maxDurationS: 1 }));
    const run = await provider.start(makeRequest(harness));
    const result = await run.result;

    expect(result.stopReason).toBe("max_duration");
    expect(result.diagnostic).toBe("max_duration_s=1 reached");
    expect(textOf(result.output)[0]).toBe("max_duration_s=1 reached");
    expect(harness.shell.executeCalls[0]?.timeoutMs).toBe(1_000);
    expect(harness.adapter.calls).toHaveLength(1);
    await run.dispose();
  }, 10_000);

  it("validates and forwards maxDurationS in plugin config", () => {
    expect(() => Config.parse({ maxDurationS: 0 })).toThrow();
    expect(() => Config.parse({ maxDurationS: 1.5 })).toThrow();
    expect(() => Config.parse({ maxDurationS: 86401 })).toThrow();
    const parsed = Config.parse({ maxDurationS: 45 });
    expect(toSubzeroConfig(parsed, "/tmp/work", "/tmp/session").maxDurationS).toBe(45);
  });

  it("prunes stale dsh session directories on start while keeping the active child session", async () => {
    const sessionsRoot = join(tmpdir(), "subzero-dsh");
    const staleDir = join(sessionsRoot, "stale-dsh-session-for-test");
    mkdirSync(staleDir, { recursive: true });
    writeFileSync(join(staleDir, "transcript.json"), "{}");
    const staleDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1_000);
    utimesSync(join(staleDir, "transcript.json"), staleDate, staleDate);
    utimesSync(staleDir, staleDate, staleDate);

    try {
      harness = await createTestHarness();
      const provider = new SubzeroSubagentProvider(harness.ctx, Config.parse({}));
      const run = await provider.start(makeRequest(harness));
      const result = await run.result;
      expect(result.stopReason).toBe("completed");
      expect(existsSync(staleDir)).toBe(false);
      expect(existsSync(join(sessionsRoot, run.id, "transcript.json"))).toBe(true);
      await run.dispose();
      rmSync(join(sessionsRoot, run.id), { recursive: true, force: true });
    } finally {
      rmSync(staleDir, { recursive: true, force: true });
    }
  });

  it("maps every SubzeroStopReason and caps diagnostics at 4096 UTF-8 bytes", () => {
    expect(mapStopReason("completed")).toBe("completed");
    expect(mapStopReason("aborted")).toBe("aborted");
    expect(mapStopReason("refusal")).toBe("refusal");
    expect(mapStopReason("max_turns")).toBe("max_turns");
    expect(mapStopReason("max_cost")).toBe("max_cost");
    expect(mapStopReason("max_duration")).toBe("max_duration");
    expect(mapStopReason("error")).toBe("error");
    expect(mapStopReason("bypassed_policy")).toBe("error");

    const base: SubzeroResult = {
      status: "completed",
      summary: "all good",
      usage: {
        inputTokens: 10,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 5,
        turns: 1,
        toolCalls: 0,
        contextEdits: 0,
        elapsedMs: 100,
      },
      transcriptPath: "/tmp/transcript.json",
    };
    expect(subzeroResultToSubagentResult(base, "[harness] turn 1")).toEqual({
      output: [
        { type: "text", text: "all good" },
        { type: "text", text: "[harness] turn 1" },
      ],
      stopReason: "completed",
    });

    const longMultibyte = "雪".repeat(2_000);
    const limited = limitSubagentDiagnostic(longMultibyte);
    expect(Buffer.byteLength(limited, "utf8")).toBeLessThanOrEqual(4_096);
    expect(limited.endsWith("\n[diagnostic truncated]")).toBe(true);
  });
});
