import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mapWithConcurrencyLimit as coreMapWithConcurrencyLimit, parseTranscriptJson } from "@subzero/core";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { TranscriptContext } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { mapWithConcurrencyLimit } from "../src/runner.js";
import { createHarness, type TestHarness } from "./helpers.js";

describe("parallel subagent delegation", () => {
  let harness: TestHarness | undefined;
  let scratch: string | undefined;

  afterEach(() => {
    harness?.dispose();
    harness = undefined;
    if (scratch !== undefined) {
      rmSync(scratch, { recursive: true, force: true });
      scratch = undefined;
    }
  });

  it("mapWithConcurrencyLimit never exceeds the limit and preserves result order", async () => {
    expect(mapWithConcurrencyLimit).toBe(coreMapWithConcurrencyLimit);
    let active = 0;
    let peak = 0;
    const results = await mapWithConcurrencyLimit([1, 2, 3, 4, 5, 6, 7, 8], 4, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return value * 10;
    });
    expect(peak).toBe(4);
    expect(results).toEqual([10, 20, 30, 40, 50, 60, 70, 80]);
  });

  it("caps 8 parallel children at 4 concurrent bash executions with isolated per-child transcripts", async () => {
    harness = await createHarness();
    scratch = mkdtempSync(join(tmpdir(), "subzero-pi-conc-"));
    const lockDir = join(scratch, "lock");
    const countFile = join(scratch, "count");
    const peakFile = join(scratch, "peak");

    const criticalSection = [
      'const fs = require("node:fs");',
      `const lock = ${JSON.stringify(lockDir)};`,
      `const countFile = ${JSON.stringify(countFile)};`,
      `const peakFile = ${JSON.stringify(peakFile)};`,
      'while (true) { try { fs.mkdirSync(lock); break; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } }',
      'const n = (fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) : 0) + 1;',
      'fs.writeFileSync(countFile, String(n));',
      'const peak = fs.existsSync(peakFile) ? Number(fs.readFileSync(peakFile, "utf8")) : 0;',
      'if (n > peak) fs.writeFileSync(peakFile, String(n));',
      'fs.rmdirSync(lock);',
      'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);',
      'while (true) { try { fs.mkdirSync(lock); break; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } }',
      'fs.writeFileSync(countFile, String(Number(fs.readFileSync(countFile, "utf8")) - 1));',
      'fs.rmdirSync(lock);',
    ].join(" ");

    const respond = (context: TranscriptContext) => {
      const firstUser = context.messages.find((message) => message.role === "user");
      const text =
        firstUser?.role === "user" && typeof firstUser.content === "string" ? firstUser.content : "";
      const index = Number(/Run task (\d+)/.exec(text)?.[1] ?? 0);
      if (context.messages.some((message) => message.role === "toolResult")) {
        return fauxAssistantMessage(`handoff-${index}`);
      }
      return fauxAssistantMessage(
        [
          fauxToolCall(
            "bash",
            {
              command: `node -e ${JSON.stringify(criticalSection)} && echo done-${index}`,
              description: `Task ${index} critical section`,
            },
            { id: `call-${index}` },
          ),
        ],
        { stopReason: "toolUse" },
      );
    };
    harness.faux.setResponses(Array.from({ length: 16 }, () => respond));

    const result = await harness.callTool({
      tasks: Array.from({ length: 8 }, (_, index) => ({
        name: `worker-${index}`,
        description: `Task ${index}`,
        prompt: `Run task ${index}`,
      })),
    });

    expect(Number(readFileSync(peakFile, "utf8"))).toBe(4);
    expect(result.details.isError).toBe(false);
    expect(result.details.children).toHaveLength(8);
    expect(result.text).toContain("Parallel: 8/8 succeeded");
    expect(result.details.usage.turns).toBe(16);
    expect(result.details.usage.toolCalls).toBe(8);

    const childDirs = readdirSync(harness.sessionsRoot);
    expect(childDirs).toHaveLength(8);
    expect(new Set(childDirs).size).toBe(8);

    const seenPrompts = new Set<string>();
    for (const childId of childDirs) {
      const transcriptPath = join(harness.sessionsRoot, childId, "transcript.json");
      expect(existsSync(transcriptPath)).toBe(true);
      const items = parseTranscriptJson(readFileSync(transcriptPath, "utf8"));
      const first = items[0];
      if (first?.type === "message" && typeof first.content === "string") {
        seenPrompts.add(first.content);
      }
      const handoffs = items.filter(
        (item) =>
          item.type === "message" &&
          item.role === "assistant" &&
          typeof item.content === "string" &&
          item.content.startsWith("handoff-"),
      );
      expect(handoffs).toHaveLength(1);
    }
    expect(seenPrompts).toEqual(new Set(Array.from({ length: 8 }, (_, index) => `Run task ${index}`)));
  });

  it("keeps successful parallel children when another child fails model resolution", async () => {
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage("ok-1"),
      fauxAssistantMessage("ok-2"),
    ]);

    const result = await harness.callTool({
      tasks: [
        { description: "good 1", prompt: "one" },
        { description: "bad", prompt: "bad", model: "nonexistent/nope" },
        { description: "good 2", prompt: "two" },
      ],
    });

    expect(result.details.isError).toBe(true);
    expect(result.text).toContain("Parallel: 2/3 succeeded");
    expect(result.text).toContain("ok-1");
    expect(result.text).toContain("ok-2");
    expect(result.text).toContain("Status: error");
    expect(result.text).toContain('Model "nonexistent/nope" was not found');
  });
});
