import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  FileTranscriptStore,
  parseTranscriptJson,
  repairToolPairs,
  serializeTranscript,
  validateTranscriptPairs,
} from "../src/index.js";
import type { TranscriptItem } from "../src/index.js";
import { createTempDir, removeTempDir } from "./helpers.js";

describe("validateTranscriptPairs", () => {
  it("accepts sequential and parallel tool call/result pairs", () => {
    const items: TranscriptItem[] = [
      { type: "message", role: "user", content: "task" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "one" },
      { type: "tool_call", callId: "c2", name: "bash", arguments: "{}" },
      { type: "tool_call", callId: "c3", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c3", output: "three" },
      { type: "tool_result", callId: "c2", output: "two" },
      { type: "message", role: "assistant", content: "done" },
    ];
    expect(validateTranscriptPairs(items)).toEqual({ valid: true });
  });

  it("rejects an unanswered tool_call before a message", () => {
    const result = validateTranscriptPairs([
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "message", role: "assistant", content: "next" },
    ]);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.reason).toContain("c1");
    }
  });

  it("rejects an unanswered tool_call at the end of the transcript", () => {
    const result = validateTranscriptPairs([{ type: "tool_call", callId: "c1", name: "bash", arguments: "{}" }]);
    expect(result.valid).toBe(false);
  });

  it("rejects orphan tool_results", () => {
    const result = validateTranscriptPairs([{ type: "tool_result", callId: "ghost", output: "x" }]);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.reason).toContain("orphan");
    }
  });

  it("rejects duplicate tool_call and duplicate tool_result callIds", () => {
    const dupCall = validateTranscriptPairs([
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "a" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "b" },
    ]);
    expect(dupCall.valid).toBe(false);
    if (!dupCall.valid) {
      expect(dupCall.reason).toContain("duplicate tool_call");
    }

    const dupResult = validateTranscriptPairs([
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "a" },
      { type: "tool_result", callId: "c1", output: "b" },
    ]);
    expect(dupResult.valid).toBe(false);
    if (!dupResult.valid) {
      expect(dupResult.reason).toContain("duplicate tool_result");
    }
  });
});

describe("FileTranscriptStore", () => {
  const tempDirs: string[] = [];
  const makeStore = (): FileTranscriptStore => {
    const dir = createTempDir("subzero-store-");
    tempDirs.push(dir);
    return new FileTranscriptStore(dir);
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("writes transcript.json atomically with a self-describing how_to_edit guide", () => {
    const store = makeStore();
    store.save([{ type: "message", role: "user", content: "hello" }]);

    const raw = readFileSync(store.transcriptPath, "utf8");
    const decoded: unknown = JSON.parse(raw);
    expect(decoded).toMatchObject({
      how_to_edit: expect.stringContaining("dataBase64"),
      items: [{ type: "message", role: "user", content: "hello" }],
    });
    expect(parseTranscriptJson(raw)).toEqual([{ type: "message", role: "user", content: "hello" }]);
    expect(readdirSync(store.sessionDir)).toEqual(["transcript.json"]);
  });

  it("detects edits by SHA-256 and only reports a rejected edit once", () => {
    const store = makeStore();
    const initial: TranscriptItem[] = [{ type: "message", role: "user", content: "hello" }];
    store.save(initial);
    expect(store.checkForEdit(initial).kind).toBe("unchanged");

    writeFileSync(store.transcriptPath, JSON.stringify({ items: [{ type: "message", role: "user", content: "edited" }] }));
    const edited = store.checkForEdit(initial);
    expect(edited.kind).toBe("edited");
    if (edited.kind === "edited") {
      expect(edited.items).toEqual([{ type: "message", role: "user", content: "edited" }]);
    }

    writeFileSync(store.transcriptPath, "{broken");
    const rejected = store.checkForEdit(initial);
    expect(rejected.kind).toBe("rejected");
    expect(store.checkForEdit(initial).kind).toBe("unchanged");
  });

  it("rejects pairing-breaking edits without losing the current items", () => {
    const store = makeStore();
    const initial: TranscriptItem[] = [
      { type: "message", role: "user", content: "hello" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "ok" },
    ];
    store.save(initial);

    writeFileSync(
      store.transcriptPath,
      JSON.stringify({
        items: [
          { type: "message", role: "user", content: "hello" },
          { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
          { type: "message", role: "assistant", content: "missing result" },
        ],
      }),
    );
    const check = store.checkForEdit(initial);
    expect(check.kind).toBe("rejected");
    if (check.kind === "rejected") {
      expect(check.items).toEqual(initial);
      expect(check.reason).toContain("c1");
    }
  });

  it("persists last_good snapshots and restores them", () => {
    const store = makeStore();
    const good: TranscriptItem[] = [{ type: "message", role: "user", content: "original" }];
    store.save(good);
    store.markAccepted(good);
    expect(existsSync(join(store.sessionDir, ".state", "transcript.last_good.json"))).toBe(true);

    const edited: TranscriptItem[] = [{ type: "message", role: "user", content: "edited" }];
    writeFileSync(store.transcriptPath, serializeTranscript(edited));
    expect(store.checkForEdit(good).kind).toBe("edited");
    expect(store.hasUnacceptedEdit()).toBe(true);

    const restored = store.restoreLastGood("reverted");
    expect(restored).toEqual([
      { type: "message", role: "user", content: "original" },
      { type: "message", role: "user", content: "reverted" },
    ]);
    expect(store.hasUnacceptedEdit()).toBe(false);
    expect(parseTranscriptJson(readFileSync(store.transcriptPath, "utf8"))).toEqual(restored);
  });

  it("repairs unanswered tool calls so aborted transcripts stay valid", () => {
    const broken: TranscriptItem[] = [
      { type: "message", role: "user", content: "task" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_call", callId: "c2", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "done" },
    ];
    expect(validateTranscriptPairs(broken).valid).toBe(false);
    const repaired = repairToolPairs(broken, "[aborted]");
    expect(validateTranscriptPairs(repaired)).toEqual({ valid: true });
    expect(repaired.at(-1)).toEqual({ type: "tool_result", callId: "c2", output: "[aborted]" });
  });
});
