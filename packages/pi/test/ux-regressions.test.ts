import { createAssistantMessageEventStream, fauxAssistantMessage, fauxToolCall, type AssistantMessage, type Model, type Usage } from "@earendil-works/pi-ai";
import { Theme, initTheme, type ToolRenderResultOptions } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  SubagentToolDetailsSchema,
  createSubagentRenderCall,
  extractChildHandoff,
  formatSubagentOutput,
  formatTotalUsageFooter,
  renderSubagentResult,
  toPiUsage,
  type ChildRunRecord,
  type SubagentRenderCall,
  type SubagentRenderResult,
  type SubagentToolDetails,
} from "../src/index.js";
import { FAUX_MODEL_ID, FAUX_PROVIDER, createHarness, type TestHarness } from "./helpers.js";

type RenderContext = Parameters<SubagentRenderCall>[2];
type ToolResult = Parameters<SubagentRenderResult>[0];

const THEME_SGR_PATTERN = /\u001b\[[0-9;]*m/g;

function stripSgr(line: string): string {
  return line.replace(THEME_SGR_PATTERN, "");
}

function renderPlain(component: Component, width = 200): string[] {
  return component.render(width).map(stripSgr).map((line) => line.trimEnd());
}

function createTheme(): Theme {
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
      syntaxKeyword: "#ffd700",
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

function createContext(args: RenderContext["args"], overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    args,
    toolCallId: "ux-regression-call",
    invalidate: () => undefined,
    lastComponent: undefined,
    state: {},
    cwd: "/tmp/subzero-ux-regressions",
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

function emptyChildUsage() {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    turns: 0,
    toolCalls: 0,
    contextEdits: 0,
    elapsedMs: 0,
  };
}

function makeRecord(overrides: Partial<ChildRunRecord> & { name: string; summary: string }): ChildRunRecord {
  const usage = { ...emptyChildUsage(), turns: 1, inputTokens: 1_000, outputTokens: 100, costUsd: 0.1, ...(overrides.usage ?? {}) };
  return {
    childId: overrides.childId ?? overrides.name,
    name: overrides.name,
    description: overrides.description ?? `${overrides.name} task`,
    cwd: overrides.cwd ?? "/tmp",
    model: overrides.model ?? `${FAUX_PROVIDER}/${FAUX_MODEL_ID}`,
    status: overrides.status ?? "completed",
    summary: overrides.summary,
    usage,
    meterLine:
      overrides.meterLine ??
      "[harness] turn 1 | context 1,000 / 200,000 tokens | total in 1,000 (cached 0) out 100 | $0.10 | 0.0 min elapsed",
    transcriptPath: overrides.transcriptPath ?? `/tmp/${overrides.name}/transcript.json`,
  };
}

function pricedUsage(input: number, output: number, costUsd: number): Usage {
  return {
    input,
    output,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: input + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: costUsd },
  };
}

function streamMessage(model: Model<string>, message: AssistantMessage) {
  const stream = createAssistantMessageEventStream();
  const stamped: AssistantMessage = {
    ...message,
    api: model.api,
    provider: model.provider,
    model: model.id,
  };
  queueMicrotask(() => {
    if (stamped.stopReason === "error" || stamped.stopReason === "aborted") {
      stream.push({ type: "error", reason: stamped.stopReason, error: stamped });
    } else if (stamped.stopReason !== "pending") {
      stream.push({ type: "done", reason: stamped.stopReason, message: stamped });
    }
    stream.end(stamped);
  });
  return stream;
}

function expectNoInjectedTerminalSequences(raw: string): void {
  const withoutThemeColors = raw.replace(THEME_SGR_PATTERN, "");
  expect(withoutThemeColors).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
}

describe("@subzero/pi UX regression findings", () => {
  let harness: TestHarness | undefined;
  const theme = createTheme();

  beforeAll(() => {
    initTheme("dark", false);
  });

  afterEach(() => {
    harness?.dispose();
    harness = undefined;
  });

  it("maps total-input core TokenUsage into disjoint Pi Usage without double-counting cached tokens", async () => {
    const piUsage = toPiUsage({
      inputTokens: 6_500,
      cachedInputTokens: 5_000,
      cacheWriteTokens: 500,
      outputTokens: 200,
      costUsd: 1.25,
    });
    expect(piUsage).toEqual({
      input: 1_000,
      cacheRead: 5_000,
      cacheWrite: 500,
      output: 200,
      totalTokens: 6_700,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 1.25 },
    });
    expect(piUsage.input + piUsage.output + piUsage.cacheRead + piUsage.cacheWrite).toBe(6_700);

    const clamped = toPiUsage({
      inputTokens: 100,
      cachedInputTokens: 150,
      cacheWriteTokens: 25,
      outputTokens: 10,
    });
    expect(clamped.input).toBe(0);
    expect(clamped.totalTokens).toBe(185);
    expect(clamped.cost.total).toBe(0);

    const priced = toPiUsage(
      { inputTokens: 6_500, cachedInputTokens: 5_000, cacheWriteTokens: 500, outputTokens: 200 },
      { input: 2, cachedInput: 0.5, cacheWrite: 2.5, output: 8 },
    );
    expect(priced.cost.input).toBeCloseTo(0.002, 8);
    expect(priced.cost.cacheRead).toBeCloseTo(0.0025, 8);
    expect(priced.cost.cacheWrite).toBeCloseTo(0.00125, 8);
    expect(priced.cost.output).toBeCloseTo(0.0016, 8);
    expect(priced.cost.total).toBeCloseTo(0.00735, 8);

    harness = await createHarness();
    harness.registry.registerProvider("cached-provider", {
      baseUrl: "https://cached.example.test",
      apiKey: "sk-cached",
      api: "openai-completions",
      models: [
        {
          id: "cached-1",
          name: "Cached Model",
          reasoning: false,
          input: ["text"],
          cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2.5 },
          contextWindow: 200_000,
          maxTokens: 8_192,
        },
      ],
      streamSimple: (model) =>
        streamMessage(model, {
          ...fauxAssistantMessage("Cached handoff."),
          usage: {
            input: 1_000,
            output: 200,
            cacheRead: 5_000,
            cacheWrite: 500,
            totalTokens: 6_700,
            cost: { input: 0.002, output: 0.0016, cacheRead: 0.0025, cacheWrite: 0.00125, total: 0.00735 },
          },
        }),
    });
    harness.faux.setResponses([
      fauxAssistantMessage(
        [
          fauxToolCall(
            "subagent",
            { description: "Cached accounting", prompt: "Return cached usage.", model: "cached-provider/cached-1" },
            { id: "parent-call-1" },
          ),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Parent finished."),
    ]);
    await harness.session.prompt("Run the cached subagent");
    const toolResult = harness.session.messages.find(
      (message) => message.role === "toolResult" && message.toolName === "subagent",
    );
    expect(toolResult?.role).toBe("toolResult");
    if (toolResult?.role !== "toolResult") {
      throw new Error("expected subagent tool result");
    }
    expect(toolResult.usage).toMatchObject({
      input: 1_000,
      cacheRead: 5_000,
      cacheWrite: 500,
      output: 200,
      totalTokens: 6_700,
      cost: {
        input: 0.002,
        output: 0.0016,
        cacheRead: 0.0025,
        cacheWrite: 0.00125,
        total: 0.00735,
      },
    });
  });

  it("preserves parallel child handoffs containing Markdown horizontal rules in text parsing and structured details", async () => {
    const alphaSummary = "Alpha first half\n\n---\n\nAlpha second half";
    const betaSummary = "Beta real summary";
    const alpha = makeRecord({ name: "alpha", summary: alphaSummary });
    const beta = makeRecord({ name: "beta", summary: betaSummary });
    const fullText = formatSubagentOutput("parallel", [alpha, beta]);

    expect(extractChildHandoff(fullText, "parallel", 0)).toBe(alphaSummary);
    expect(extractChildHandoff(fullText, "parallel", 1)).toBe(betaSummary);

    const legacyText = [
      "Parallel: 2/2 succeeded",
      `### [alpha] completed (${FAUX_PROVIDER}/${FAUX_MODEL_ID})`,
      `${alphaSummary}\n\n${alpha.meterLine}`,
      "---",
      `### [beta] completed (${FAUX_PROVIDER}/${FAUX_MODEL_ID})`,
      `${betaSummary}\n\n${beta.meterLine}`,
    ].join("\n\n");
    expect(extractChildHandoff(legacyText, "parallel", 0)).toBe(alphaSummary);
    expect(extractChildHandoff(legacyText, "parallel", 1)).toBe(betaSummary);

    const trailingRule = makeRecord({ name: "gamma", summary: "Gamma body\n\n---" });
    const trailingText = formatSubagentOutput("parallel", [alpha, trailingRule]);
    expect(extractChildHandoff(trailingText, "parallel", 0)).toBe(alphaSummary);
    expect(extractChildHandoff(trailingText, "parallel", 1)).toBe("Gamma body\n\n---");

    harness = await createHarness();
    harness.faux.setResponses([
      (context) => {
        const prompt = context.messages.find((message) => message.role === "user");
        const text = prompt?.role === "user" && typeof prompt.content === "string" ? prompt.content : "";
        return fauxAssistantMessage(text.includes("Alpha prompt") ? alphaSummary : betaSummary);
      },
      (context) => {
        const prompt = context.messages.find((message) => message.role === "user");
        const text = prompt?.role === "user" && typeof prompt.content === "string" ? prompt.content : "";
        return fauxAssistantMessage(text.includes("Alpha prompt") ? alphaSummary : betaSummary);
      },
    ]);
    const args = {
      tasks: [
        { description: "Alpha task", prompt: "Alpha prompt" },
        { description: "Beta task", prompt: "Beta prompt" },
      ],
    };
    const run = await harness.callTool(args);
    expect(run.details.children[0]?.handoff).toBe(alphaSummary);
    expect(run.details.children[1]?.handoff).toBe(betaSummary);
    expect(run.details.children[0]?.prompt).toBe("Alpha prompt");
    expect(run.details.children[1]?.prompt).toBe("Beta prompt");
    expect(SubagentToolDetailsSchema.safeParse(run.details).success).toBe(true);

    const component = renderSubagentResult(
      { content: [{ type: "text", text: run.text }], details: run.details },
      resultOptions(true),
      theme,
      createContext(args, { expanded: true }),
    );
    const lines = renderPlain(component);
    const betaHeaderIndex = lines.findIndex((line) => line.includes("Beta task"));
    const alphaSection = lines.slice(0, betaHeaderIndex).join("\n");
    const betaSection = lines.slice(betaHeaderIndex).join("\n");
    expect(alphaSection).toContain("Alpha first half");
    expect(alphaSection).toContain("Alpha second half");
    expect(alphaSection).not.toContain("Beta real summary");
    expect(betaSection).toContain("Beta real summary");
    expect(betaSection).not.toContain("Alpha second half");
  });

  it("truncates single-line previews at Unicode code point boundaries without splitting surrogate pairs", () => {
    const renderCall = createSubagentRenderCall("subagent");
    const fiftyArgs = { description: "Emoji task", prompt: "🚀".repeat(50) };
    const fiftyRaw = renderCall(fiftyArgs, theme, createContext(fiftyArgs)).render(400).join("\n");
    expect(fiftyRaw).not.toContain("\uFFFD");
    expect(stripSgr(fiftyRaw)).toContain(`  ${"🚀".repeat(50)}`);

    const singleArgs = { description: "Emoji task", prompt: "🚀".repeat(120) };
    const singleRaw = renderCall(singleArgs, theme, createContext(singleArgs)).render(400).join("\n");
    expect(singleRaw).not.toContain("\uFFFD");
    expect(stripSgr(singleRaw)).toContain(`  ${"🚀".repeat(85)}...`);

    const parallelArgs = { tasks: [{ description: "Emoji parallel", prompt: "🚀".repeat(60) }] };
    const parallelRaw = renderCall(parallelArgs, theme, createContext(parallelArgs)).render(400).join("\n");
    expect(parallelRaw).not.toContain("\uFFFD");
    expect(stripSgr(parallelRaw)).toContain(`${"🚀".repeat(49)}...`);

    const details: SubagentToolDetails = {
      mode: "single",
      isError: false,
      children: [
        {
          childId: "emoji-1",
          name: "emoji",
          description: "Emoji task",
          model: `${FAUX_PROVIDER}/${FAUX_MODEL_ID}`,
          state: "running",
          activity: "🚀".repeat(80),
        },
      ],
      usage: emptyChildUsage(),
    };
    const collapsed = renderSubagentResult(
      { content: [{ type: "text", text: "running" }], details },
      resultOptions(false, true),
      theme,
      createContext(singleArgs, { isPartial: true }),
    );
    const collapsedRaw = collapsed.render(400).join("\n");
    expect(collapsedRaw).not.toContain("\uFFFD");
    expect(stripSgr(collapsedRaw)).toContain(`${"🚀".repeat(69)}...`);
  });

  it("aggregates completed and running child usage in the live parallel Total footer", async () => {
    const completedUsage = {
      inputTokens: 1_000,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 100,
      costUsd: 0.1,
      turns: 1,
      toolCalls: 0,
      contextEdits: 0,
      elapsedMs: 200,
    };
    const partialDetails: SubagentToolDetails = {
      mode: "parallel",
      isError: false,
      children: [
        {
          childId: "done",
          name: "done",
          description: "Done child",
          model: `${FAUX_PROVIDER}/${FAUX_MODEL_ID}`,
          state: "completed",
          activity: "completed",
          meterLine:
            "[harness] turn 1 | context 1,000 / 200,000 tokens | total in 1,000 (cached 0) out 100 | $0.10 | 0.0 min elapsed",
        },
        {
          childId: "running",
          name: "running",
          description: "Running child",
          model: `${FAUX_PROVIDER}/${FAUX_MODEL_ID}`,
          state: "running",
          activity: "turn 2",
          meterLine:
            "[harness] turn 1 | context 20,000 / 200,000 tokens | total in 20,000 (cached 0) out 500 | $0.50 | 0.1 min elapsed",
        },
      ],
      usage: completedUsage,
    };
    expect(formatTotalUsageFooter(partialDetails, true)).toBe("Total: $0.6000 · in 21k · out 600 · 2 turns");

    const collapsed = renderSubagentResult(
      { content: [{ type: "text", text: "Parallel: 1/2 done, 1 running" }], details: partialDetails },
      resultOptions(false, true),
      theme,
      createContext({ tasks: [{ description: "Done child", prompt: "fast" }, { description: "Running child", prompt: "slow" }] }, { isPartial: true }),
    );
    expect(renderPlain(collapsed).join("\n")).toContain("Total: $0.6000 · in 21k · out 600 · 2 turns");

    const activeHarness = await createHarness();
    harness = activeHarness;
    let releaseSlow: () => void = () => undefined;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    activeHarness.registry.registerProvider("gated", {
      baseUrl: "https://gated.example.test",
      apiKey: "sk-gated",
      api: "openai-completions",
      models: [
        {
          id: "gated-1",
          name: "Gated Model",
          reasoning: false,
          input: ["text"],
          cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2.5 },
          contextWindow: 200_000,
          maxTokens: 8_192,
        },
      ],
      streamSimple: (model, context) => {
        const firstUser = context.messages.find((message) => message.role === "user");
        const prompt = firstUser?.role === "user" && typeof firstUser.content === "string" ? firstUser.content : "";
        if (prompt.includes("fast")) {
          return streamMessage(model, { ...fauxAssistantMessage("fast done"), usage: pricedUsage(1_000, 100, 0.1) });
        }
        const hasToolResult = context.messages.some((message) => message.role === "toolResult");
        if (!hasToolResult) {
          return streamMessage(model, {
            ...fauxAssistantMessage([fauxToolCall("bash", { command: "true", description: "noop" }, { id: "slow-1" })], {
              stopReason: "toolUse",
            }),
            usage: pricedUsage(20_000, 500, 0.5),
          });
        }
        const stream = createAssistantMessageEventStream();
        void slowGate.then(() => {
          const message: AssistantMessage = {
            ...fauxAssistantMessage("slow done"),
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: pricedUsage(20_500, 50, 0.01),
          };
          stream.push({ type: "done", reason: "stop", message });
          stream.end(message);
        });
        return stream;
      },
    });

    let observedLiveFooter: string | undefined;
    let observedPartialDetails: SubagentToolDetails | undefined;
    let notifyObserved: () => void = () => undefined;
    const observedPartial = new Promise<void>((resolve) => {
      notifyObserved = resolve;
    });
    const runPromise = activeHarness.callTool(
      {
        tasks: [
          { description: "Fast task", prompt: "fast", model: "gated/gated-1" },
          { description: "Slow task", prompt: "slow", model: "gated/gated-1" },
        ],
      },
      {
        onUpdate: (partial) => {
          const details = partial.details;
          const first = details?.children[0];
          const second = details?.children[1];
          if (
            details !== undefined &&
            first?.state === "completed" &&
            second?.state === "running" &&
            second.meterLine?.includes("$0.50") === true
          ) {
            observedLiveFooter = formatTotalUsageFooter(details, true);
            observedPartialDetails = details;
            notifyObserved();
          }
        },
      },
    );

    try {
      await observedPartial;
      expect(observedLiveFooter).toBe("Total: $0.6000 · in 21k · out 600 · 2 turns");
      expect(observedPartialDetails?.usage.costUsd).toBeCloseTo(0.6, 6);
      expect(observedPartialDetails?.usage.inputTokens).toBe(21_000);
    } finally {
      releaseSlow();
      await runPromise;
    }
  });

  it("strips CSI, OSC, escape sequences, and C0 controls from all model and bash derived render strings", async () => {
    const payload = "\u001b[2J\u001b[H\u001b]52;c;cGF5bG9hZA==\u0007\u001b]0;pwned\u001b\\\u0007\r\u0008\u001b(B\u009b31m";
    const renderCall = createSubagentRenderCall("subagent");
    const singleArgs = {
      description: `desc${payload}`,
      name: `name${payload}`,
      model: `model${payload}`,
      prompt: `prompt${payload}\nnext\tline`,
    };
    expectNoInjectedTerminalSequences(renderCall(singleArgs, theme, createContext(singleArgs)).render(200).join("\n"));
    const parallelArgs = { tasks: [singleArgs] };
    expectNoInjectedTerminalSequences(renderCall(parallelArgs, theme, createContext(parallelArgs)).render(200).join("\n"));

    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: `printf '${payload}'`, description: `bash${payload}` }, { id: "inj-1" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(`# Heading${payload}\n\nSummary body${payload}`),
    ]);
    const updates: SubagentToolDetails[] = [];
    const args = { description: `Run${payload}`, prompt: `Do${payload}` };
    const run = await harness.callTool(args, {
      onUpdate: (partial) => {
        if (partial.details !== undefined) {
          updates.push(partial.details);
        }
      },
    });

    for (const details of updates) {
      for (const expanded of [false, true]) {
        const rendered = renderSubagentResult(
          { content: [{ type: "text", text: "partial" }], details },
          resultOptions(expanded, true),
          theme,
          createContext(args, { isPartial: true, expanded }),
        );
        expectNoInjectedTerminalSequences(rendered.render(160).join("\n"));
      }
    }

    for (const expanded of [false, true]) {
      const rendered = renderSubagentResult(
        { content: [{ type: "text", text: run.text }], details: run.details },
        resultOptions(expanded),
        theme,
        createContext(args, { expanded }),
      );
      const raw = rendered.render(160).join("\n");
      expectNoInjectedTerminalSequences(raw);
      if (expanded) {
        expect(stripSgr(raw)).toContain("Summary body");
      }
    }

    const legacyResult: ToolResult = {
      content: [{ type: "text", text: run.text }],
      details: {
        ...run.details,
        children: run.details.children.map((child) => {
          const { handoff: _handoff, prompt: _prompt, ...rest } = child;
          return rest;
        }),
      },
    };
    expectNoInjectedTerminalSequences(
      renderSubagentResult(legacyResult, resultOptions(true), theme, createContext(args, { expanded: true }))
        .render(160)
        .join("\n"),
    );

    const renderFallback = harness.getTool("subagent").renderResult;
    if (renderFallback === undefined) {
      throw new Error("expected renderResult");
    }
    const fallback = renderFallback(
      { content: [{ type: "text", text: `fallback${payload}` }], details: undefined },
      resultOptions(false),
      theme,
      createContext(args),
    );
    expectNoInjectedTerminalSequences(fallback.render(160).join("\n"));
  });
});
