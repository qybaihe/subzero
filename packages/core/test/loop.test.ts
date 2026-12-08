import { execFile } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEOUT_S,
  ModelCallError,
  parseTimeoutSeconds,
  parseTranscriptJson,
  runSubzero,
  truncateMiddle,
  validateTranscriptPairs,
} from "../src/index.js";
import type {
  ModelResponse,
  SubzeroEvent,
  SubzeroResult,
  SubzeroRunOptions,
  TranscriptItem,
} from "../src/index.js";
import {
  bashCallResponse,
  createFakeHost,
  createTempDir,
  makeUsage,
  removeTempDir,
  textResponse,
} from "./helpers.js";

describe("runSubzero", () => {
  const tempDirs: string[] = [];

  const setup = (): { workdir: string; sessionDir: string } => {
    const workdir = createTempDir("subzero-work-");
    const sessionDir = createTempDir("subzero-session-");
    tempDirs.push(workdir, sessionDir);
    return { workdir, sessionDir };
  };

  const readTranscript = (result: SubzeroResult): TranscriptItem[] =>
    parseTranscriptJson(readFileSync(result.transcriptPath, "utf8"));

  const run = (
    host: ReturnType<typeof createFakeHost>,
    dirs: { workdir: string; sessionDir: string },
    overrides: Partial<SubzeroRunOptions> = {},
  ): Promise<SubzeroResult> =>
    runSubzero({
      host,
      config: { workdir: dirs.workdir, sessionDir: dirs.sessionDir },
      task: "solve the task",
      ...overrides,
    });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("completes when the model replies without tool calls and records a meter line", async () => {
    const dirs = setup();
    const events: SubzeroEvent[] = [];
    const host = createFakeHost({
      callModel: (request) => {
        expect(request.systemPrompt).toContain(`${dirs.sessionDir}/transcript.json`);
        expect(request.tools).toHaveLength(1);
        return textResponse("Produced report.md in the workdir.", makeUsage({ inputTokens: 1_000, outputTokens: 50 }));
      },
    });

    const result = await run(host, dirs, { onEvent: (event) => events.push(event) });

    expect(result.status).toBe("completed");
    expect(result.summary).toBe("Produced report.md in the workdir.");
    expect(result.usage.turns).toBe(1);
    expect(result.usage.toolCalls).toBe(0);
    expect(result.usage.inputTokens).toBe(1_000);

    const transcript = readTranscript(result);
    expect(transcript[0]).toEqual({ type: "message", role: "user", content: "solve the task" });
    expect(transcript[1]).toEqual({ type: "message", role: "assistant", content: "Produced report.md in the workdir." });
    expect(transcript[2]?.type).toBe("message");
    if (transcript[2]?.type === "message") {
      expect(transcript[2].content).toMatch(/^\[harness\] turn 1 \| context 1,000 \/ 200,000 tokens \|/);
    }
    expect(events.at(-1)).toEqual({ type: "finished", status: "completed", summary: result.summary });
  });

  it("omits meter lines when meter is false", async () => {
    const dirs = setup();
    const host = createFakeHost({ callModel: () => textResponse("done") });
    const result = await runSubzero({
      host,
      config: { workdir: dirs.workdir, sessionDir: dirs.sessionDir, meter: false },
      task: "task",
    });
    const transcript = readTranscript(result);
    expect(transcript).toHaveLength(2);
  });

  it("forwards model-set timeout_s and falls back to the default timeout", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (_request, index) => {
        if (index === 0) {
          return bashCallResponse([
            { callId: "c1", command: "sleep 1", timeout_s: 900 },
            { callId: "c2", command: "echo default" },
          ]);
        }
        return textResponse("finished");
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(host.bashRequests.map((req) => req.timeoutS)).toEqual([900, 120]);
    expect(result.usage.toolCalls).toBe(2);

    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
    expect(transcript.some((item) => item.type === "tool_result" && item.callId === "c1")).toBe(true);
    expect(transcript.some((item) => item.type === "tool_result" && item.callId === "c2")).toBe(true);
  });

  it("enforces maxDurationS before a turn, clamps bash timeout_s to remaining budget, and stops after tools", async () => {
    const dirs = setup();
    let clock = 0;
    const host = createFakeHost({
      now: () => {
        clock += 100;
        return clock;
      },
      callModel: () => bashCallResponse([{ callId: "c1", command: "sleep 30", timeout_s: 120 }]),
      execBash: () => {
        clock += 2_500;
        return { type: "exited", output: "finished work", exitCode: 0 };
      },
    });

    const result = await runSubzero({
      host,
      config: {
        workdir: dirs.workdir,
        sessionDir: dirs.sessionDir,
        maxDurationS: parseTimeoutSeconds(3, DEFAULT_TIMEOUT_S),
      },
      task: "long task",
    });

    expect(result.status).toBe("max_duration");
    expect(result.summary).toBe("max_duration_s=3 reached");
    expect(host.bashRequests[0]?.timeoutS).toBeLessThanOrEqual(3);
    expect(host.modelRequests).toHaveLength(1);
    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
    expect(transcript.some((item) => item.type === "tool_result" && item.output.includes("finished work"))).toBe(true);
  });

  it("clamps each subsequent bash call to the remaining wall-clock budget", async () => {
    const dirs = setup();
    let clock = 0;
    const host = createFakeHost({
      now: () => clock,
      callModel: (_request, index) =>
        index === 0
          ? bashCallResponse([
              { callId: "c1", command: "first" },
              { callId: "c2", command: "second", timeout_s: 60 },
            ])
          : textResponse("done"),
      execBash: () => {
        clock += 1_600;
        return { type: "exited", output: "ok", exitCode: 0 };
      },
    });

    const result = await runSubzero({
      host,
      config: {
        workdir: dirs.workdir,
        sessionDir: dirs.sessionDir,
        maxDurationS: parseTimeoutSeconds(3, DEFAULT_TIMEOUT_S),
      },
      task: "two calls",
    });

    expect(result.status).toBe("max_duration");
    expect(host.bashRequests.map((req) => req.timeoutS)).toEqual([3, 2]);
  });

  it("returns max_duration before starting a model call when the budget is already exhausted", async () => {
    const dirs = setup();
    let ticks = 0;
    const host = createFakeHost({
      now: () => (ticks++ === 0 ? 0 : 5_000),
      callModel: () => textResponse("should not run"),
    });

    const result = await runSubzero({
      host,
      config: {
        workdir: dirs.workdir,
        sessionDir: dirs.sessionDir,
        maxDurationS: parseTimeoutSeconds(1, DEFAULT_TIMEOUT_S),
      },
      task: "expired",
    });

    expect(result.status).toBe("max_duration");
    expect(result.summary).toBe("max_duration_s=1 reached");
    expect(host.modelRequests).toHaveLength(0);
  });

  it("syncs transcript.json edits between multiple tool calls in the same model turn", async () => {
    const dirs = setup();
    let diskAtSecondCall: TranscriptItem[] = [];
    const host = createFakeHost({
      callModel: (_request, index) =>
        index === 0
          ? bashCallResponse([
              { callId: "c1", command: "edit transcript" },
              { callId: "c2", command: "read transcript" },
            ])
          : textResponse("done"),
      execBash: (request) => {
        if (request.command === "edit transcript") {
          writeFileSync(
            `${dirs.sessionDir}/transcript.json`,
            JSON.stringify({ items: [{ type: "message", role: "user", content: "shortened by call 1" }] }),
          );
          return { type: "exited", output: "edited", exitCode: 0 };
        }
        diskAtSecondCall = parseTranscriptJson(readFileSync(`${dirs.sessionDir}/transcript.json`, "utf8"));
        return { type: "exited", output: "saw shortened", exitCode: 0 };
      },
    });

    const result = await runSubzero({
      host,
      config: { workdir: dirs.workdir, sessionDir: dirs.sessionDir, meter: false },
      task: "original very long task",
    });

    expect(result.status).toBe("completed");
    expect(diskAtSecondCall[0]).toEqual({ type: "message", role: "user", content: "shortened by call 1" });
    expect(validateTranscriptPairs(diskAtSecondCall)).toEqual({ valid: true });
    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
    expect(transcript[0]).toEqual({ type: "message", role: "user", content: "shortened by call 1" });
    expect(
      transcript.some((item) => item.type === "tool_result" && item.callId === "c1" && item.output.includes("edited")),
    ).toBe(true);
    expect(
      transcript.some(
        (item) => item.type === "tool_result" && item.callId === "c2" && item.output.includes("saw shortened"),
      ),
    ).toBe(true);
  });

  it("stops on max_duration after an incomplete model response exhausts the wall-clock budget", async () => {
    const dirs = setup();
    let clock = 0;
    const host = createFakeHost({
      now: () => clock,
      callModel: () => {
        clock += 2_000;
        return { type: "incomplete", items: [], usage: makeUsage() };
      },
    });

    const result = await runSubzero({
      host,
      config: {
        workdir: dirs.workdir,
        sessionDir: dirs.sessionDir,
        maxDurationS: parseTimeoutSeconds(2, DEFAULT_TIMEOUT_S),
      },
      task: "cut off",
    });

    expect(result.status).toBe("max_duration");
    expect(host.modelRequests).toHaveLength(1);
  });

  it("middle-truncates long bash output and saves the full output under log/outputs", async () => {
    const dirs = setup();
    const longOutput = `${"A".repeat(500)}${"B".repeat(500)}`;
    const host = createFakeHost({
      callModel: (_request, index) =>
        index === 0 ? bashCallResponse([{ callId: "c1", command: "generate" }]) : textResponse("done"),
      execBash: () => ({ type: "exited", output: longOutput, exitCode: 0 }),
    });

    const result = await runSubzero({
      host,
      config: { workdir: dirs.workdir, sessionDir: dirs.sessionDir, maxToolOutputChars: 100 },
      task: "task",
    });

    const transcript = readTranscript(result);
    const toolResult = transcript.find((item) => item.type === "tool_result");
    expect(toolResult?.type).toBe("tool_result");
    if (toolResult?.type === "tool_result") {
      expect(toolResult.output.length).toBeLessThan(300);
      expect(toolResult.output).toContain("chars truncated");
      expect(toolResult.output.startsWith("AAA")).toBe(true);
      expect(toolResult.output).toContain("BBB");
    }

    const outputsDir = `${dirs.sessionDir}/log/outputs`;
    const files = readdirSync(outputsDir);
    expect(files).toHaveLength(1);
    const savedFile = files[0];
    if (savedFile !== undefined) {
      const full = readFileSync(`${outputsDir}/${savedFile}`, "utf8");
      expect(full).toContain(longOutput);
    }
  });

  it("adopts pre-turn transcript edits between turns", async () => {
    const dirs = setup();
    const events: SubzeroEvent[] = [];
    let secondTurnItems: readonly TranscriptItem[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "step one" }]);
        }
        secondTurnItems = request.items;
        return textResponse("done after pre-turn edit");
      },
    });

    const result = await run(host, dirs, {
      onEvent: (event) => {
        events.push(event);
        if (event.type === "turn_start" && event.turn === 2) {
          const current = parseTranscriptJson(readFileSync(`${dirs.sessionDir}/transcript.json`, "utf8"));
          const pair = current.filter((item) => item.type === "tool_call" || item.type === "tool_result");
          const edited: TranscriptItem[] = [
            { type: "message", role: "user", content: "condensed task" },
            ...pair,
          ];
          writeFileSync(`${dirs.sessionDir}/transcript.json`, JSON.stringify({ items: edited }));
        }
      },
    });

    expect(result.status).toBe("completed");
    expect(secondTurnItems[0]).toEqual({ type: "message", role: "user", content: "condensed task" });
    expect(events.some((event) => event.type === "context_edit" && event.when === "pre_turn")).toBe(true);
  });

  it("adopts mid-turn transcript edits while preserving the current turn tail", async () => {
    const dirs = setup();
    const events: SubzeroEvent[] = [];
    let secondTurnItems: readonly TranscriptItem[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return {
            type: "completed",
            items: [
              { type: "message", role: "assistant", content: "running a command" },
              {
                type: "tool_call",
                callId: "c1",
                name: "bash",
                arguments: JSON.stringify({ command: "edit-context", description: "edit context" }),
              },
            ],
            usage: makeUsage(),
          };
        }
        secondTurnItems = request.items;
        return textResponse("done");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({ items: [{ type: "message", role: "user", content: "rewritten by model" }] }),
        );
        return { type: "exited", output: "edited", exitCode: 0 };
      },
    });

    const result = await run(host, dirs, { onEvent: (event) => events.push(event) });

    expect(result.status).toBe("completed");
    expect(secondTurnItems.slice(0, 4)).toEqual([
      { type: "message", role: "user", content: "rewritten by model" },
      { type: "message", role: "assistant", content: "running a command" },
      {
        type: "tool_call",
        callId: "c1",
        name: "bash",
        arguments: JSON.stringify({ command: "edit-context", description: "edit context" }),
      },
      { type: "tool_result", callId: "c1", output: "edited\n[exit 0, 0.0s]" },
    ]);
    const editEvent = events.find((event) => event.type === "context_edit");
    expect(editEvent).toMatchObject({ type: "context_edit", when: "mid_turn" });
    expect(result.usage.contextEdits).toBe(1);
  });

  it("rejects malformed JSON edits, keeps the previous transcript, and appends a note", async () => {
    const dirs = setup();
    let secondTurnItems: readonly TranscriptItem[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "break-json" }]);
        }
        secondTurnItems = request.items;
        return textResponse("recovered from bad json");
      },
      execBash: () => {
        writeFileSync(`${dirs.sessionDir}/transcript.json`, "{not valid json");
        return { type: "exited", output: "wrote bad json", exitCode: 0 };
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(secondTurnItems[0]).toEqual({ type: "message", role: "user", content: "solve the task" });
    expect(
      secondTurnItems.some(
        (item) => item.type === "message" && typeof item.content === "string" && item.content.includes("edit was rejected"),
      ),
    ).toBe(true);
  });

  it("rejects tool-pairing violations locally and keeps the previous transcript", async () => {
    const dirs = setup();
    let secondTurnItems: readonly TranscriptItem[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "break-pairs" }]);
        }
        secondTurnItems = request.items;
        return textResponse("recovered from bad pairs");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({
            items: [
              { type: "message", role: "user", content: "solve the task" },
              { type: "tool_call", callId: "dangling", name: "bash", arguments: "{}" },
              { type: "message", role: "assistant", content: "no result for dangling" },
            ],
          }),
        );
        return { type: "exited", output: "wrote broken pairs", exitCode: 0 };
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(
      secondTurnItems.some(
        (item) => item.type === "message" && typeof item.content === "string" && item.content.includes("dangling"),
      ),
    ).toBe(true);
    expect(
      secondTurnItems.some(
        (item) => item.type === "message" && typeof item.content === "string" && item.content.includes("edit was rejected"),
      ),
    ).toBe(true);
  });

  it("rolls back to transcript.last_good.json on HTTP 400 after an edit and retries", async () => {
    const dirs = setup();
    const events: SubzeroEvent[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "edit-context" }]);
        }
        if (index === 1) {
          const hasBadEdit = request.items.some(
            (item) => item.type === "message" && item.content === "edited context rejected by provider",
          );
          if (hasBadEdit) {
            throw new ModelCallError("Bad Request", { status: 400, body: "unsupported content block in transcript" });
          }
        }
        if (index === 2) {
          const stillHasBadEdit = request.items.some(
            (item) => item.type === "message" && item.content === "edited context rejected by provider",
          );
          expect(stillHasBadEdit).toBe(false);
          expect(
            request.items.some(
              (item) =>
                item.type === "message" &&
                typeof item.content === "string" &&
                item.content.includes("HTTP 400"),
            ),
          ).toBe(true);
          return textResponse("completed after rollback");
        }
        return textResponse("unexpected extra call");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({ items: [{ type: "message", role: "user", content: "edited context rejected by provider" }] }),
        );
        return { type: "exited", output: "ok", exitCode: 0 };
      },
    });

    const result = await run(host, dirs, { onEvent: (event) => events.push(event) });

    expect(result.status).toBe("completed");
    expect(result.summary).toBe("completed after rollback");
    expect(host.modelRequests).toHaveLength(3);
    expect(events.some((event) => event.type === "context_revert")).toBe(true);
    expect(readTranscript(result)[0]).toEqual({ type: "message", role: "user", content: "solve the task" });
  });

  it("returns error on HTTP 400 when no transcript edit is pending", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: () => {
        throw new ModelCallError("Bad Request", { status: 400, body: "bad request" });
      },
    });
    const result = await run(host, dirs);
    expect(result.status).toBe("error");
    expect(host.modelRequests).toHaveLength(1);
  });

  it("stops on max_turns, max_cost, refusal, abort, and 3 consecutive empty replies", async () => {
    const maxTurnsDirs = setup();
    const alwaysTools = createFakeHost({ callModel: () => bashCallResponse([{ callId: "c1", command: "true" }]) });
    const maxTurnsResult = await runSubzero({
      host: alwaysTools,
      config: { workdir: maxTurnsDirs.workdir, sessionDir: maxTurnsDirs.sessionDir, maxTurns: 2 },
      task: "loop",
    });
    expect(maxTurnsResult.status).toBe("max_turns");
    expect(maxTurnsResult.usage.turns).toBe(2);

    const maxCostDirs = setup();
    const costly = createFakeHost({
      callModel: () => textResponse("spent", makeUsage({ costUsd: 0.05 })),
    });
    const maxCostResult = await runSubzero({
      host: costly,
      config: { workdir: maxCostDirs.workdir, sessionDir: maxCostDirs.sessionDir, maxCostUsd: 0.01 },
      task: "spend",
    });
    expect(maxCostResult.status).toBe("completed");

    const maxCostToolsDirs = setup();
    const costlyTools = createFakeHost({
      callModel: () => bashCallResponse([{ callId: "c1", command: "true" }], makeUsage({ costUsd: 0.05 })),
    });
    const maxCostToolsResult = await runSubzero({
      host: costlyTools,
      config: { workdir: maxCostToolsDirs.workdir, sessionDir: maxCostToolsDirs.sessionDir, maxCostUsd: 0.01 },
      task: "spend",
    });
    expect(maxCostToolsResult.status).toBe("max_cost");

    const refusalDirs = setup();
    const refusalItems: TranscriptItem[] = [
      { type: "message", role: "assistant", content: "cannot help" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
    ];
    const refusalResponse: ModelResponse = { type: "refusal", reason: "safety classifier", items: refusalItems, usage: makeUsage() };
    const refusing = createFakeHost({ callModel: () => refusalResponse });
    const refusalResult = await run(refusing, refusalDirs);
    expect(refusalResult.status).toBe("refusal");
    expect(refusalResult.summary).toBe("safety classifier");
    expect(readTranscript(refusalResult)).toEqual([{ type: "message", role: "user", content: "solve the task" }]);

    const abortDirs = setup();
    const controller = new AbortController();
    const aborting = createFakeHost({
      callModel: () =>
        bashCallResponse([
          { callId: "c1", command: "first" },
          { callId: "c2", command: "second" },
        ]),
      execBash: (request) => {
        controller.abort();
        return { type: "aborted", output: `stopped ${request.command}` };
      },
    });
    const abortResult = await run(aborting, abortDirs, { signal: controller.signal });
    expect(abortResult.status).toBe("aborted");
    const abortTranscript = readTranscript(abortResult);
    expect(validateTranscriptPairs(abortTranscript)).toEqual({ valid: true });
    expect(aborting.bashRequests).toHaveLength(1);

    const emptyDirs = setup();
    const empty = createFakeHost({
      callModel: () => ({ type: "completed", items: [], usage: makeUsage() }),
    });
    const emptyResult = await run(empty, emptyDirs);
    expect(emptyResult.status).toBe("error");
    expect(emptyResult.usage.turns).toBe(3);
  });

  it("returns tool errors to the model for malformed bash arguments without crashing", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (_request, index): ModelResponse => {
        if (index === 0) {
          return {
            type: "completed",
            items: [{ type: "tool_call", callId: "c1", name: "bash", arguments: "{bad" }],
            usage: makeUsage(),
          };
        }
        return textResponse("saw tool error");
      },
    });
    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(host.bashRequests).toHaveLength(0);
    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
    expect(
      transcript.some((item) => item.type === "tool_result" && item.output.includes("invalid arguments")),
    ).toBe(true);
  });

  it("adopts edits written by real bash commands across consecutive turns", async () => {
    const dirs = setup();
    const runFile = promisify(execFile);
    const rewriteScript = (label: string): string =>
      `node -e 'const fs = require("node:fs"); const p = process.argv[1]; const doc = JSON.parse(fs.readFileSync(p, "utf8")); doc.items = [{ type: "message", role: "user", content: ${JSON.stringify(label)} }]; fs.writeFileSync(p, JSON.stringify(doc));' ${dirs.sessionDir}/transcript.json`;

    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: rewriteScript("compact-1") }]);
        }
        if (index === 1) {
          expect(request.items[0]).toEqual({ type: "message", role: "user", content: "compact-1" });
          return bashCallResponse([{ callId: "c2", command: rewriteScript("compact-2") }]);
        }
        expect(request.items[0]).toEqual({ type: "message", role: "user", content: "compact-2" });
        return textResponse("done with real bash edits");
      },
      execBash: async (request) => {
        const { stdout, stderr } = await runFile("bash", ["-lc", request.command], { cwd: dirs.workdir });
        return { type: "exited", output: `${stdout}${stderr}`, exitCode: 0 };
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(result.usage.contextEdits).toBe(2);
    const transcript = readTranscript(result);
    expect(transcript[0]).toEqual({ type: "message", role: "user", content: "compact-2" });
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
  });

  it("continues after an incomplete response without tool calls", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return { type: "incomplete", items: [], usage: makeUsage() };
        }
        expect(
          request.items.some(
            (item) => item.type === "message" && typeof item.content === "string" && item.content.includes("cut off"),
          ),
        ).toBe(true);
        return textResponse("finished after cut off");
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(result.usage.turns).toBe(2);
    expect(result.summary).toBe("finished after cut off");
  });

  it("truncateMiddle keeps short text unchanged", () => {
    expect(truncateMiddle("short", 100)).toBe("short");
    const truncated = truncateMiddle("abcdefghij", 6, "/tmp/full.txt");
    expect(truncated).toContain("truncated; full output: /tmp/full.txt");
  });

  it("renames duplicate and blank callIds so the transcript stays valid", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (_request, index) => {
        if (index <= 1) {
          return bashCallResponse([{ callId: "call_1", command: `echo turn-${index}` }]);
        }
        if (index === 2) {
          return {
            type: "completed",
            usage: makeUsage(),
            items: [
              {
                type: "tool_call",
                callId: "   ",
                name: "bash",
                arguments: JSON.stringify({ command: "echo blank", description: "run" }),
              },
            ],
          };
        }
        return textResponse("done");
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
    const ids = transcript.filter((item) => item.type === "tool_call").map((item) => item.callId);
    expect(new Set(ids).size).toBe(3);
  });

  it("does not persist truncated JSON tool arguments that would fail the next API call", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return {
            type: "incomplete",
            usage: makeUsage(),
            items: [
              {
                type: "tool_call",
                callId: "trunc_1",
                name: "bash",
                arguments: '{"command":"echo truncated',
              },
            ],
          };
        }
        const call = request.items.find((item) => item.type === "tool_call" && item.name === "bash");
        expect(call?.type === "tool_call" && call.arguments).toBe("{}");
        const result = request.items.find((item) => item.type === "tool_result");
        expect(result?.type === "tool_result" && result.output).toContain("invalid arguments");
        return textResponse("recovered from truncated tool call");
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(host.bashRequests).toHaveLength(0);
    expect(result.summary).toBe("recovered from truncated tool call");
  });

  it("preserves current-turn tool output when rolling back an edited transcript on HTTP 400", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "work" }]);
        }
        if (index === 1) {
          throw new ModelCallError("Bad Request", { status: 400, body: "bad edit" });
        }
        expect(
          request.items.some(
            (item) => item.type === "tool_result" && item.callId === "c1" && item.output.includes("IMPORTANT_TOOL_OUTPUT"),
          ),
        ).toBe(true);
        return textResponse("recovered");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({ items: [{ type: "message", role: "user", content: "bad-edit" }] }),
        );
        return { type: "exited", output: "IMPORTANT_TOOL_OUTPUT", exitCode: 0 };
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    expect(validateTranscriptPairs(readTranscript(result))).toEqual({ valid: true });
  });

  it("preserves executed tool output across consecutive mid-turn and pre-turn edits on HTTP 400", async () => {
    const dirs = setup();
    const events: SubzeroEvent[] = [];
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "step1" }]);
        }
        if (index === 1) {
          throw new ModelCallError("Bad Request", { status: 400, body: "bad pre_turn edit" });
        }
        expect(
          request.items.some(
            (item) => item.type === "tool_result" && item.callId === "c1" && item.output.includes("IMPORTANT_OUTPUT"),
          ),
        ).toBe(true);
        return textResponse("done");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({ items: [{ type: "message", role: "user", content: "mid-turn-edit" }] }),
        );
        return { type: "exited", output: "IMPORTANT_OUTPUT", exitCode: 0 };
      },
    });

    const result = await run(host, dirs, {
      onEvent: (event) => {
        events.push(event);
        if (event.type === "turn_start" && event.turn === 2) {
          writeFileSync(
            `${dirs.sessionDir}/transcript.json`,
            JSON.stringify({ items: [{ type: "message", role: "user", content: "pre-turn-edit" }] }),
          );
        }
      },
    });
    expect(result.status).toBe("completed");
    const transcript = readTranscript(result);
    expect(
      transcript.some((item) => item.type === "tool_result" && item.output.includes("IMPORTANT_OUTPUT")),
    ).toBe(true);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
  });

  it("preserves prior turn tool output when a pre-turn edit without mid-turn edit rolls back on HTTP 400", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "step1" }]);
        }
        if (index === 1) {
          throw new ModelCallError("Bad Request", { status: 400, body: "bad pre_turn edit" });
        }
        expect(
          request.items.some(
            (item) => item.type === "tool_result" && item.callId === "c1" && item.output.includes("IMPORTANT_OUTPUT"),
          ),
        ).toBe(true);
        return textResponse("done");
      },
      execBash: () => ({ type: "exited", output: "IMPORTANT_OUTPUT", exitCode: 0 }),
    });

    const result = await run(host, dirs, {
      onEvent: (event) => {
        if (event.type === "turn_start" && event.turn === 2) {
          writeFileSync(
            `${dirs.sessionDir}/transcript.json`,
            JSON.stringify({ items: [{ type: "message", role: "user", content: "pre-turn-edit" }] }),
          );
        }
      },
    });
    expect(result.status).toBe("completed");
    expect(
      readTranscript(result).some(
        (item) => item.type === "tool_result" && item.output.includes("IMPORTANT_OUTPUT"),
      ),
    ).toBe(true);
  });

  it("preserves tool output across two consecutive HTTP 400 rollbacks before a model call succeeds", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "c1", command: "step1" }]);
        }
        if (index === 1 || index === 2) {
          throw new ModelCallError("Bad Request", { status: 400, body: `bad edit ${index}` });
        }
        expect(
          request.items.some(
            (item) => item.type === "tool_result" && item.callId === "c1" && item.output.includes("IMPORTANT_OUTPUT"),
          ),
        ).toBe(true);
        return textResponse("done");
      },
      execBash: () => {
        writeFileSync(
          `${dirs.sessionDir}/transcript.json`,
          JSON.stringify({ items: [{ type: "message", role: "user", content: "mid-turn-edit" }] }),
        );
        return { type: "exited", output: "IMPORTANT_OUTPUT", exitCode: 0 };
      },
    });

    const result = await run(host, dirs, {
      onEvent: (event) => {
        if (event.type === "turn_start" && (event.turn === 2 || event.turn === 3)) {
          writeFileSync(
            `${dirs.sessionDir}/transcript.json`,
            JSON.stringify({ items: [{ type: "message", role: "user", content: `pre-turn-edit-${event.turn}` }] }),
          );
        }
      },
    });
    expect(result.status).toBe("completed");
    expect(
      readTranscript(result).some(
        (item) => item.type === "tool_result" && item.output.includes("IMPORTANT_OUTPUT"),
      ),
    ).toBe(true);
  });

  it("renames model callIds that collide with callIds introduced by a transcript edit", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (_request, index) => {
        if (index === 0) {
          return bashCallResponse([{ callId: "toolu_1", command: "compact" }]);
        }
        if (index === 1) {
          return bashCallResponse([{ callId: "toolu_2", command: "next" }]);
        }
        return textResponse("done");
      },
      execBash: (request) => {
        if (request.command === "compact") {
          writeFileSync(
            `${dirs.sessionDir}/transcript.json`,
            JSON.stringify({
              items: [
                { type: "message", role: "user", content: "original task" },
                { type: "tool_call", callId: "toolu_2", name: "bash", arguments: "{}" },
                { type: "tool_result", callId: "toolu_2", output: "summarized earlier result" },
              ],
            }),
          );
        }
        return { type: "exited", output: "ok", exitCode: 0 };
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
    const transcript = readTranscript(result);
    expect(validateTranscriptPairs(transcript)).toEqual({ valid: true });
  });

  it("orders assistant text before tool calls within a model turn", async () => {
    const dirs = setup();
    const host = createFakeHost({
      callModel: (request, index) => {
        if (index === 0) {
          return {
            type: "completed",
            usage: makeUsage(),
            items: [
              {
                type: "tool_call",
                callId: "t1",
                name: "bash",
                arguments: JSON.stringify({ command: "ls", description: "ls" }),
              },
              { type: "message", role: "assistant", content: "Checking files." },
            ],
          };
        }
        const callIdx = request.items.findIndex((item) => item.type === "tool_call");
        const resultIdx = request.items.findIndex((item) => item.type === "tool_result");
        const between = request.items.slice(callIdx + 1, resultIdx);
        expect(between.every((item) => item.type !== "message" || item.role !== "assistant")).toBe(true);
        return textResponse("done");
      },
    });

    const result = await run(host, dirs);
    expect(result.status).toBe("completed");
  });
});
