import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseTranscriptJson, type TranscriptItem } from "@subzero/core";
import { createAssistantMessageEventStream, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { createSubzeroExtension } from "../src/index.js";
import { createHarness, type TestHarness } from "./helpers.js";

function readChildTranscripts(sessionsRoot: string): { childId: string; items: TranscriptItem[] }[] {
  if (!existsSync(sessionsRoot)) {
    return [];
  }
  return readdirSync(sessionsRoot)
    .sort()
    .map((childId) => ({
      childId,
      items: parseTranscriptJson(readFileSync(join(sessionsRoot, childId, "transcript.json"), "utf8")),
    }));
}

function findSubagentResult(messages: readonly { role: string }[], toolName = "subagent"): ToolResultMessage {
  const match = messages.find(
    (message): message is ToolResultMessage => message.role === "toolResult" && "toolName" in message && message.toolName === toolName,
  );
  if (match === undefined) {
    throw new Error(`No toolResult found for ${toolName}`);
  }
  return match;
}

function resultText(message: ToolResultMessage): string {
  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

describe("@subzero/pi extension", () => {
  let harness: TestHarness | undefined;

  afterEach(() => {
    harness?.dispose();
    harness = undefined;
  });

  it("registers the subagent tool on a real AgentSession by default and honors a custom name", async () => {
    harness = await createHarness();
    expect(harness.session.getActiveToolNames()).toContain("subagent");
    expect(harness.getTool("subagent").description).toContain("Subzero's zero-bloat subagent engine");
    harness.dispose();

    harness = await createHarness({ toolName: "freehand_subagent" });
    expect(harness.session.getActiveToolNames()).toContain("freehand_subagent");
    expect(harness.session.getToolDefinition("subagent")).toBeUndefined();
  });

  it("falls back to freehand_subagent when another extension already registered subagent", async () => {
    harness = await createHarness({
      extraExtensionFactories: [
        {
          name: "other-subagent",
          factory: (pi) => {
            pi.registerTool({
              name: "subagent",
              label: "Other Subagent",
              description: "Another subagent implementation",
              parameters: { type: "object", properties: {} },
              execute: async () => ({ content: [{ type: "text", text: "other" }], details: {} }),
            });
          },
        },
      ],
    });
    const tools = harness.session.getAllTools();
    expect(tools.find((tool) => tool.name === "subagent")?.description).toBe("Another subagent implementation");
    expect(tools.find((tool) => tool.name === "freehand_subagent")?.description).toContain("Subzero's zero-bloat subagent engine");
  });

  it("runs a full parent -> subagent -> bash -> handoff flow with isolated transcript and meter", async () => {
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("subagent", { description: "Write proof file", prompt: "Write proof.txt and report its contents." }, { id: "p1" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "printf 'subzero-ran' > proof.txt && cat proof.txt", description: "Write and read proof" }, { id: "c1" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Created proof.txt containing subzero-ran."),
      fauxAssistantMessage("The subagent finished the task."),
    ]);

    await harness.session.prompt("Delegate writing proof.txt");

    expect(readFileSync(join(harness.workdir, "proof.txt"), "utf8")).toBe("subzero-ran");
    expect(harness.session.getLastAssistantText()).toBe("The subagent finished the task.");

    const toolResult = findSubagentResult(harness.session.messages);
    const text = resultText(toolResult);
    expect(text).toContain("Created proof.txt containing subzero-ran.");
    expect(text).toMatch(/\[harness\] turn 2 \| context [\d,]+ \/ 200,000 tokens \| total in [\d,]+ \(cached [\d,]+\) out [\d,]+ \| \$0\.00 \|/);
    expect(toolResult.isError).toBe(false);
    expect(toolResult.usage?.output).toBeGreaterThan(0);
    expect(toolResult.usage?.cacheWrite).toBeGreaterThan(0);

    const transcripts = readChildTranscripts(harness.sessionsRoot);
    expect(transcripts).toHaveLength(1);
    const child = transcripts[0];
    expect(child?.items[0]).toEqual({
      type: "message",
      role: "user",
      content: "Write proof.txt and report its contents.",
    });
    const meterMessages = child?.items.filter(
      (item) =>
        item.type === "message" &&
        item.role === "user" &&
        typeof item.content === "string" &&
        item.content.startsWith("[harness] turn "),
    );
    expect(meterMessages?.length).toBe(2);
  });

  it("propagates real dollar cost from a priced Pi provider into usage details and the meter line", async () => {
    harness = await createHarness();
    harness.registry.registerProvider("priced", {
      baseUrl: "https://priced.example.test",
      apiKey: "sk-priced",
      api: "openai-completions",
      models: [
        {
          id: "priced-1",
          name: "Priced Model",
          reasoning: true,
          input: ["text"],
          cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2.5 },
          contextWindow: 200_000,
          maxTokens: 8_192,
        },
      ],
      streamSimple: (model) => {
        const stream = createAssistantMessageEventStream();
        queueMicrotask(() => {
          const message = {
            ...fauxAssistantMessage("Priced child done."),
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: {
              input: 1_000,
              output: 200,
              cacheRead: 500,
              cacheWrite: 100,
              totalTokens: 1_800,
              cost: { input: 0.8, output: 0.016, cacheRead: 0.25, cacheWrite: 0.25, total: 1.316 },
            },
          };
          stream.push({ type: "done", reason: "stop", message });
          stream.end(message);
        });
        return stream;
      },
    });

    const result = await harness.callTool({
      description: "Priced task",
      prompt: "Finish immediately.",
      model: "priced/priced-1",
    });

    expect(result.details.isError).toBe(false);
    expect(result.details.usage.costUsd).toBeCloseTo(1.316, 6);
    expect(result.details.usage.inputTokens).toBe(1_600);
    expect(result.details.usage.cachedInputTokens).toBe(500);
    expect(result.details.usage.cacheWriteTokens).toBe(100);
    expect(result.details.usage.outputTokens).toBe(200);
    expect(result.text).toContain("Priced child done.");
    expect(result.text).toContain("$1.32");
  });

  it("rejects invalid parameters without calling the model and marks the tool result as error", async () => {
    harness = await createHarness();
    const tooMany = Array.from({ length: 9 }, (_, index) => ({ description: `t${index}`, prompt: "work" }));
    const result = await harness.callTool({ tasks: tooMany });

    expect(result.details.isError).toBe(true);
    expect(result.text).toContain("Invalid subagent parameters");
    expect(harness.faux.state.callCount).toBe(0);
  });

  it("rolls back a model-edited transcript when the provider rejects it with HTTP 400", async () => {
    harness = await createHarness();
    const sessionsRoot = harness.sessionsRoot;

    harness.faux.setResponses([
      (_context, streamOptions) => {
        const childId = streamOptions?.sessionId;
        if (childId === undefined) {
          throw new Error("expected sessionId for child model call");
        }
        const transcriptPath = join(sessionsRoot, childId, "transcript.json");
        const script = [
          'const fs = require("node:fs");',
          `const p = ${JSON.stringify(transcriptPath)};`,
          'const d = JSON.parse(fs.readFileSync(p, "utf8"));',
          'd.items.push({ type: "message", role: "user", content: "edited-note" });',
          'fs.writeFileSync(p, JSON.stringify(d));',
        ].join(" ");
        return fauxAssistantMessage(
          [fauxToolCall("bash", { command: `node -e ${JSON.stringify(script)}`, description: "Edit transcript" }, { id: "b1" })],
          { stopReason: "toolUse" },
        );
      },
      fauxAssistantMessage("", { stopReason: "error", errorMessage: "400: provider rejected edited transcript" }),
      fauxAssistantMessage("Recovered after rollback."),
    ]);

    const result = await harness.callTool({ description: "recover", prompt: "original-task" });
    expect(result.details.isError).toBe(false);
    expect(result.text).toContain("Recovered after rollback.");
    expect(harness.faux.state.callCount).toBe(3);

    const transcripts = readChildTranscripts(sessionsRoot);
    expect(transcripts).toHaveLength(1);
    const raw = JSON.stringify(transcripts[0]?.items);
    expect(raw).toContain("the API rejected your edited transcript (HTTP 400)");
    const editedNotes = transcripts[0]?.items.filter(
      (item) => item.type === "message" && typeof item.content === "string" && item.content.includes("edited-note"),
    );
    expect(editedNotes).toEqual([]);
  });

  it("aborts an in-flight child bash command when the tool signal aborts", async () => {
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "sleep 30 & echo $! > abort.pid; wait", description: "Long sleep" }, { id: "s1" })],
        { stopReason: "toolUse" },
      ),
    ]);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 100);
    const result = await harness.callTool(
      { description: "abortable", prompt: "sleep" },
      { signal: controller.signal },
    );
    clearTimeout(timer);

    expect(result.details.isError).toBe(true);
    expect(result.details.children[0]?.state).toBe("aborted");
    expect(result.text).toContain("Status: aborted");
    const pid = Number(readFileSync(join(harness.workdir, "abort.pid"), "utf8").trim());
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
