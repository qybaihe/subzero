import { fauxAssistantMessage, type TextContent } from "@earendil-works/pi-ai";
import { Theme, initTheme, type ToolRenderResultOptions } from "@earendil-works/pi-coding-agent";
import { Container, Text, type Component } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SubagentParamsInput, SubagentRenderCall, SubagentToolDetails } from "../src/index.js";
import { createHarness, type TestHarness } from "./helpers.js";

type RenderContext = Parameters<SubagentRenderCall>[2];

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

function stripAnsi(line: string): string {
  return line.replace(ANSI_PATTERN, "");
}

function renderPlain(component: Component, width = 120): string[] {
  return component.render(width).map(stripAnsi).map((line) => line.trimEnd());
}

function createTestTheme(): Theme {
  return new Theme(
    {
      accent: "#00d7ff",
      border: "#5f5f5f",
      borderAccent: "#00d7ff",
      borderMuted: "#444444",
      success: "#00d75f",
      error: "#ff5f5f",
      warning: "#ffd700",
      muted: "#a8a8a8",
      dim: "#767676",
      text: "#eeeeee",
      thinkingText: "#b2b2b2",
      userMessageText: "#eeeeee",
      customMessageText: "#eeeeee",
      customMessageLabel: "#00d7ff",
      toolTitle: "#ffffff",
      toolOutput: "#d0d0d0",
      mdHeading: "#ffd700",
      mdLink: "#5fafd7",
      mdLinkUrl: "#a8a8a8",
      mdCode: "#00d7ff",
      mdCodeBlock: "#00d75f",
      mdCodeBlockBorder: "#a8a8a8",
      mdQuote: "#a8a8a8",
      mdQuoteBorder: "#a8a8a8",
      mdHr: "#a8a8a8",
      mdListBullet: "#00d7ff",
      toolDiffAdded: "#00d75f",
      toolDiffRemoved: "#ff5f5f",
      toolDiffContext: "#a8a8a8",
      syntaxComment: "#a8a8a8",
      syntaxKeyword: "#5fafd7",
      syntaxFunction: "#ffd700",
      syntaxVariable: "#87d7ff",
      syntaxString: "#d7d75f",
      syntaxNumber: "#00d75f",
      syntaxType: "#00d7ff",
      syntaxOperator: "#a8a8a8",
      syntaxPunctuation: "#a8a8a8",
      thinkingOff: "#5f5f5f",
      thinkingMinimal: "#5f5f5f",
      thinkingLow: "#5f5f5f",
      thinkingMedium: "#5f5f5f",
      thinkingHigh: "#5f5f5f",
      thinkingXhigh: "#5f5f5f",
      bashMode: "#00d75f",
    },
    {
      selectedBg: "#005f87",
      userMessageBg: "#262626",
      customMessageBg: "#262626",
      toolPendingBg: "#1c1c1c",
      toolSuccessBg: "#1c1c1c",
      toolErrorBg: "#3a1c1c",
    },
    "truecolor",
    { appearance: "dark", dim: ["dim"] },
  );
}

function createRenderContext(args: SubagentParamsInput, overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    args,
    toolCallId: "render-test-call",
    invalidate: () => undefined,
    lastComponent: undefined,
    state: {},
    cwd: "/tmp/subzero-render",
    executionStarted: true,
    argsComplete: true,
    isPartial: false,
    expanded: false,
    showImages: false,
    isError: false,
    durationMs: undefined,
    outputPad: 1,
    keyText: () => "ctrl+o",
    keyHint: (_id, description) => `ctrl+o ${description}`,
    ...overrides,
  };
}

function resultOptions(expanded: boolean, isPartial = false): ToolRenderResultOptions {
  return { expanded, isPartial };
}

const SAMPLE_DETAILS: SubagentToolDetails = {
  mode: "single",
  isError: false,
  children: [
    {
      childId: "child-1",
      name: "proof-writer",
      description: "Write proof file",
      model: "faux/faux-frontier",
      state: "completed",
      activity: "completed",
      meterLine:
        "[harness] turn 2 | context 2,450 / 200,000 tokens | total in 1,600 (cached 500) out 200 | $1.32 | 0.1 min elapsed",
    },
  ],
  usage: {
    inputTokens: 1_600,
    cachedInputTokens: 500,
    cacheWriteTokens: 100,
    outputTokens: 200,
    costUsd: 1.316,
    turns: 2,
    toolCalls: 1,
    contextEdits: 0,
    elapsedMs: 1_250,
  },
};

describe("@subzero/pi native TUI rendering", () => {
  let harness: TestHarness | undefined;
  const theme = createTestTheme();

  beforeAll(() => {
    initTheme("dark", false);
  });

  afterEach(() => {
    harness?.dispose();
    harness = undefined;
  });

  it("renders a native single-task call header and dim prompt preview", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    expect(tool.renderCall).toBeDefined();
    if (tool.renderCall === undefined) {
      return;
    }
    const args = {
      description: "Fix the failing core test",
      prompt: "Run pnpm -C packages/core test,\nfix the failure,\nand report the files you changed.",
    };
    const component = tool.renderCall(args, theme, createRenderContext(args));
    expect(component).toBeInstanceOf(Text);
    const plain = renderPlain(component);
    expect(plain[0]).toBe("subagent Fix the failing core test");
    expect(plain[1]).toBe(
      "  Run pnpm -C packages/core test, fix the failure, and report the files you changed.",
    );
    const raw = component.render(120).join("\n");
    expect(raw).toContain(theme.getFgAnsi("toolTitle"));
    expect(raw).toContain(theme.getFgAnsi("accent"));
    expect(raw).toContain("\u001b[2m");
  });

  it("renders parallel call previews with numbered tasks, models, and overflow count", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderCall === undefined) {
      throw new Error("expected renderCall");
    }
    const args = {
      tasks: [
        { description: "Audit core", prompt: "Review packages/core for bugs and report findings.", model: "anthropic/claude-opus-5-5" },
        { description: "Audit pi", prompt: "Review packages/pi for bugs and report findings." },
        { description: "Audit bash", prompt: "Review bash executor timeouts and process group cleanup." },
        { description: "Audit meter", prompt: "Review meter formatting." },
      ],
    };
    const plain = renderPlain(tool.renderCall(args, theme, createRenderContext(args)));
    expect(plain).toEqual([
      "subagent parallel (4 tasks)",
      "  1. Audit core [anthropic/claude-opus-5-5] Review packages/core for bugs and report findings.",
      "  2. Audit pi Review packages/pi for bugs and report findings.",
      "  3. Audit bash Review bash executor timeouts and process group...",
      "  ... +1 more",
    ]);
  });

  it("handles streaming partial call arguments without throwing", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderCall === undefined) {
      throw new Error("expected renderCall");
    }
    const emptyArgs = {};
    const emptyLines = renderPlain(tool.renderCall(emptyArgs, theme, createRenderContext(emptyArgs, { argsComplete: false })));
    expect(emptyLines).toEqual(["subagent ..."]);

    const partialParallel = { tasks: [{ description: "Partial task", prompt: "stream still writing" }] };
    const parallelLines = renderPlain(
      tool.renderCall(partialParallel, theme, createRenderContext(partialParallel, { argsComplete: false })),
    );
    expect(parallelLines).toEqual([
      "subagent parallel (1 tasks)",
      "  1. Partial task stream still writing",
    ]);
  });

  it("renders a compact collapsed card with success glyph, activity, meter stats, and total footer", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const args = { description: "Write proof file", prompt: "Write proof.txt and report its contents." };
    const text =
      "Created **proof.txt** containing `subzero-ran`.\n\n[harness] turn 2 | context 2,450 / 200,000 tokens | total in 1,600 (cached 500) out 200 | $1.32 | 0.1 min elapsed";
    const component = tool.renderResult(
      { content: [{ type: "text", text }], details: SAMPLE_DETAILS },
      resultOptions(false),
      theme,
      createRenderContext(args),
    );
    expect(component).toBeInstanceOf(Text);
    const plain = renderPlain(component);
    expect(plain).toEqual([
      "✓ Write proof file · completed · turn 2 · in 1.6k · out 200 · $1.3200",
      "Total: $1.3160 · in 1.6k (cached 500) · out 200 · 2 turns · 1.3s",
      "(ctrl+o to expand)",
    ]);
    const raw = component.render(120).join("\n");
    expect(raw).toContain(`${theme.getFgAnsi("success")}✓`);
  });

  it("renders per-child status glyphs and live streaming totals for parallel partial updates", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const args = {
      tasks: [
        { description: "Finished child", prompt: "Done prompt" },
        { description: "Running child", prompt: "Running prompt" },
        { description: "Queued child", prompt: "Queued prompt" },
        { description: "Failed child", prompt: "Failed prompt" },
      ],
    };
    const details: SubagentToolDetails = {
      mode: "parallel",
      isError: true,
      children: [
        {
          childId: "c1",
          name: "Finished child",
          description: "Finished child",
          model: "faux/faux-frontier",
          state: "completed",
          activity: "completed",
          meterLine:
            "[harness] turn 1 | context 1,000 / 200,000 tokens | total in 1,000 (cached 200) out 100 | $0.10 | 0.0 min elapsed",
        },
        {
          childId: "c2",
          name: "Running child",
          description: "Running child",
          model: "faux/faux-frontier",
          state: "running",
          activity: "$ pnpm -C packages/pi test",
          meterLine:
            "[harness] turn 2 | context 2,000 / 200,000 tokens | total in 2,500 (cached 1,000) out 300 | $0.25 | 0.1 min elapsed",
        },
        {
          childId: "",
          name: "Queued child",
          description: "Queued child",
          model: "faux/faux-frontier",
          state: "pending",
          activity: "queued",
        },
        {
          childId: "c4",
          name: "Failed child",
          description: "Failed child",
          model: "faux/faux-frontier",
          state: "aborted",
          activity: "aborted",
        },
      ],
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        turns: 0,
        toolCalls: 0,
        contextEdits: 0,
        elapsedMs: 400,
      },
    };
    const component = tool.renderResult(
      { content: [{ type: "text", text: "Parallel: 1/4 done, 1 running" }], details },
      resultOptions(false, true),
      theme,
      createRenderContext(args, { isPartial: true }),
    );
    const plain = renderPlain(component);
    expect(plain).toEqual([
      "✓ Finished child · completed · turn 1 · in 1.0k · out 100 · $0.1000",
      "… Running child · $ pnpm -C packages/pi test · turn 2 · in 2.5k · out 300 · $0.2500",
      "… Queued child · queued",
      "✗ Failed child · aborted",
      "Total: $0.3500 · in 3.5k (cached 1.2k) · out 400 · 3 turns",
    ]);
    const raw = component.render(120).join("\n");
    expect(raw).toContain(`${theme.getFgAnsi("warning")}…`);
    expect(raw).toContain(`${theme.getFgAnsi("error")}✗`);
  });

  it("renders an expanded Container with full prompt, markdown handoff, state, and meter line", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const args = {
      description: "Write proof file",
      prompt: "Write proof.txt and report its contents.\nInclude every verification command you ran.",
    };
    const text =
      "Created **proof.txt** containing `subzero-ran`.\n\n[harness] turn 2 | context 2,450 / 200,000 tokens | total in 1,600 (cached 500) out 200 | $1.32 | 0.1 min elapsed";
    const component = tool.renderResult(
      { content: [{ type: "text", text }], details: SAMPLE_DETAILS },
      resultOptions(true),
      theme,
      createRenderContext(args, { expanded: true }),
    );
    expect(component).toBeInstanceOf(Container);
    const plain = renderPlain(component, 140);
    const joined = plain.join("\n");
    expect(joined).toContain("✓ Write proof file (faux/faux-frontier) [completed]");
    expect(joined).toContain("─── Task ───");
    expect(joined).toContain("Write proof.txt and report its contents.");
    expect(joined).toContain("Include every verification command you ran.");
    expect(joined).toContain("─── Output ───");
    expect(joined).toContain("Created proof.txt containing subzero-ran.");
    expect(joined).not.toContain("**proof.txt**");
    expect(joined).toContain(
      "[harness] turn 2 | context 2,450 / 200,000 tokens | total in 1,600 (cached 500) out 200 | $1.32 | 0.1 min elapsed",
    );
    expect(joined).toContain("Total: $1.3160 · in 1.6k (cached 500) · out 200 · 2 turns · 1.3s");
  });

  it("renders max_duration state in collapsed, expanded, and legacy parallel outputs", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const details: SubagentToolDetails = {
      mode: "parallel",
      isError: true,
      children: [
        {
          childId: "slow",
          name: "Slow child",
          description: "Slow task",
          model: "faux/faux-frontier",
          state: "max_duration",
          activity: "max_duration",
        },
      ],
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        turns: 0,
        toolCalls: 0,
        contextEdits: 0,
        elapsedMs: 1_000,
      },
    };
    const text = [
      "Parallel: 0/1 succeeded",
      "### [Slow child] max_duration (faux/faux-frontier)",
      "Status: max_duration\nmax_duration_s=1 reached\nTranscript: /tmp/slow/transcript.json",
      "[harness] turn 0 | context 0 tokens | total in 0 (cached 0) out 0 | $0.00 | 0.0 min elapsed",
    ].join("\n\n");
    const collapsed = tool.renderResult(
      { content: [{ type: "text", text }], details },
      resultOptions(false),
      theme,
      createRenderContext({ tasks: [{ description: "Slow task", prompt: "Sleep" }] }),
    );
    expect(renderPlain(collapsed).join("\n")).toContain("✗ Slow task · max_duration");

    const { handoff: _handoff, ...withoutHandoff } = details.children[0]!;
    const legacyDetails: SubagentToolDetails = { ...details, children: [withoutHandoff] };
    const expanded = tool.renderResult(
      { content: [{ type: "text", text }], details: legacyDetails },
      resultOptions(true),
      theme,
      createRenderContext({ tasks: [{ description: "Slow task", prompt: "Sleep" }] }, { expanded: true }),
    );
    const expandedPlain = renderPlain(expanded, 140).join("\n");
    expect(expandedPlain).toContain("[max_duration]");
    expect(expandedPlain).toContain("max_duration_s=1 reached");
  });

  it("renders per-child prompts, handoffs, and error text in expanded parallel mode", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const args = {
      tasks: [
        { description: "Alpha task", prompt: "Full alpha instructions with enough detail to verify wrapping." },
        { description: "Beta task", prompt: "Full beta instructions that fail." },
      ],
    };
    const details: SubagentToolDetails = {
      mode: "parallel",
      isError: true,
      children: [
        {
          childId: "a",
          name: "alpha",
          description: "Alpha task",
          model: "faux/faux-frontier",
          state: "completed",
          activity: "completed",
          meterLine:
            "[harness] turn 1 | context 800 / 200,000 tokens | total in 800 (cached 0) out 50 | $0.01 | 0.0 min elapsed",
        },
        {
          childId: "b",
          name: "beta",
          description: "Beta task",
          model: "faux/faux-frontier",
          state: "error",
          activity: "error",
        },
      ],
      usage: {
        inputTokens: 800,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 50,
        costUsd: 0.01,
        turns: 1,
        toolCalls: 0,
        contextEdits: 0,
        elapsedMs: 900,
      },
    };
    const text = [
      "Parallel: 1/2 succeeded",
      "### [alpha] completed (faux/faux-frontier)",
      "Alpha finished cleanly.",
      "[harness] turn 1 | context 800 / 200,000 tokens | total in 800 (cached 0) out 50 | $0.01 | 0.0 min elapsed",
      "---",
      "### [beta] error (faux/faux-frontier)",
      "Status: error\nUnknown model \"missing/model\"\nTranscript: /tmp/subzero/b/transcript.json",
      "[harness] turn 0 | context 0 tokens | total in 0 (cached 0) out 0 | $0.00 | 0.0 min elapsed",
    ].join("\n\n");
    const component = tool.renderResult(
      { content: [{ type: "text", text }], details },
      resultOptions(true),
      theme,
      createRenderContext(args, { expanded: true, isError: true }),
    );
    expect(component).toBeInstanceOf(Container);
    const plain = renderPlain(component, 110);
    const joined = plain.join("\n");
    expect(joined).toContain("◐ parallel 1/2 tasks");
    expect(joined).toContain("─── ✓ Alpha task (faux/faux-frontier) [completed]");
    expect(joined).toContain("Task: Full alpha instructions with enough detail to verify wrapping.");
    expect(joined).toContain("Alpha finished cleanly.");
    expect(joined).toContain("─── ✗ Beta task (faux/faux-frontier) [error]");
    expect(joined).toContain("Task: Full beta instructions that fail.");
    expect(joined).toContain('Status: error\nUnknown model "missing/model"\nTranscript: /tmp/subzero/b/transcript.json');
    expect(joined).toContain("Total: $0.0100 · in 800 · out 50 · 1 turn · 0.9s");
  });

  it("falls back to plain text when details are missing or invalid", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const context = createRenderContext({});
    const missing = tool.renderResult(
      { content: [{ type: "text", text: "legacy plain output" }], details: undefined },
      resultOptions(false),
      theme,
      context,
    );
    expect(renderPlain(missing)).toEqual(["legacy plain output"]);

    const invalid = tool.renderResult(
      { content: [{ type: "text", text: "malformed details fallback" }], details: { children: "not-an-array" } },
      resultOptions(true),
      theme,
      createRenderContext({}, { lastComponent: missing }),
    );
    expect(invalid).toBe(missing);
    expect(renderPlain(invalid)).toEqual(["malformed details fallback"]);

    const emptyChildren = tool.renderResult(
      {
        content: [{ type: "text", text: "Invalid subagent parameters: description is required" }],
        details: {
          mode: "single",
          isError: true,
          children: [],
          usage: {
            inputTokens: 0,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            turns: 0,
            toolCalls: 0,
            contextEdits: 0,
            elapsedMs: 0,
          },
        },
      },
      resultOptions(false),
      theme,
      createRenderContext({}),
    );
    expect(renderPlain(emptyChildren)).toEqual(["Invalid subagent parameters: description is required"]);
  });

  it("keeps long multi-line bash activity on one compact collapsed line and full text in expanded mode", async () => {
    harness = await createHarness();
    const tool = harness.getTool("subagent");
    if (tool.renderResult === undefined) {
      throw new Error("expected renderResult");
    }
    const longCommand = `$ node -e '\nconst fs = require("node:fs");\n${"const value = 1; ".repeat(8)}\n'`;
    const args = { description: "Inline script task", prompt: "Run the inline script." };
    const details: SubagentToolDetails = {
      mode: "single",
      isError: false,
      children: [
        {
          childId: "inline-1",
          name: "inline",
          description: "Inline script task",
          model: "faux/faux-frontier",
          state: "running",
          activity: longCommand,
        },
      ],
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        turns: 0,
        toolCalls: 1,
        contextEdits: 0,
        elapsedMs: 50,
      },
    };
    const collapsed = tool.renderResult(
      { content: [{ type: "text", text: "turn 1..." }], details },
      resultOptions(false, true),
      theme,
      createRenderContext(args, { isPartial: true }),
    );
    const collapsedPlain = renderPlain(collapsed, 200);
    expect(collapsedPlain).toHaveLength(1);
    expect(collapsedPlain[0]).toMatch(/^… Inline script task · \$ node -e ' const fs = require\("node:fs"\); const value = 1; const\.\.\.$/);

    const expanded = tool.renderResult(
      { content: [{ type: "text", text: "turn 1..." }], details },
      resultOptions(true, true),
      theme,
      createRenderContext(args, { isPartial: true, expanded: true }),
    );
    const expandedPlain = renderPlain(expanded, 200).join("\n");
    expect(expandedPlain).toContain("Activity: $ node -e '\nconst fs = require(\"node:fs\");\nconst value = 1; const value = 1;");
  });

  it("renders real AgentSession execution output in collapsed and expanded modes", async () => {
    harness = await createHarness();
    harness.faux.setResponses([fauxAssistantMessage("Handoff from real session.")]);
    const args = { description: "Session render check", prompt: "Reply with a concise handoff." };
    const run = await harness.callTool(args);
    const tool = harness.getTool("subagent");
    if (tool.renderCall === undefined || tool.renderResult === undefined) {
      throw new Error("expected renderers");
    }
    const content: TextContent[] = [{ type: "text", text: run.text }];
    const result = { content, details: run.details };

    const collapsed = tool.renderResult(result, resultOptions(false), theme, createRenderContext(args));
    const collapsedPlain = renderPlain(collapsed).join("\n");
    expect(collapsedPlain).toContain("✓ Session render check");
    expect(collapsedPlain).toContain("Total: $");
    expect(collapsedPlain).toContain("(ctrl+o to expand)");

    const expanded = tool.renderResult(result, resultOptions(true), theme, createRenderContext(args, { expanded: true }));
    const expandedPlain = renderPlain(expanded).join("\n");
    expect(expandedPlain).toContain("Reply with a concise handoff.");
    expect(expandedPlain).toContain("[harness] turn 1 | context");
  });
});
