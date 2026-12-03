import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelCallError } from "@subzero/core";
import type { TranscriptItem } from "@subzero/core";
import { parseToolCallId } from "../src/ids.js";
import { createImageAdmitter, promptToTask, transcriptToMessages } from "../src/messages.js";
import { collectModelResponse, dshUsageToSubzero } from "../src/stream.js";
import { createTestHarness, fromChunks, parseAttachmentId } from "./helpers.js";
import type { TestHarness } from "./helpers.js";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("transcript and stream conversion", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  it("converts user, assistant+tool_call, standalone tool_call, and tool_result items to DSH messages", async () => {
    harness = await createTestHarness();
    const admit = createImageAdmitter(harness.attachments);
    const items: TranscriptItem[] = [
      { type: "message", role: "user", content: "inspect the repo" },
      { type: "message", role: "assistant", content: "running two checks" },
      { type: "tool_call", callId: "call-1", name: "bash", arguments: '{"command":"pwd","description":"pwd"}' },
      { type: "tool_call", callId: "call-2", name: "bash", arguments: '{"command":"ls","description":"ls"}' },
      { type: "tool_result", callId: "call-1", output: "/tmp\n[exit 0, 0.1s]" },
      { type: "tool_result", callId: "call-2", output: "file.txt\n[exit 0, 0.1s]" },
      { type: "tool_call", callId: "call-3", name: "bash", arguments: '{"command":"whoami","description":"whoami"}' },
      { type: "tool_result", callId: "call-3", output: "user\n[exit 0, 0.1s]" },
    ];

    const messages = await transcriptToMessages(items, { provider: "p", model: "m" }, admit);
    expect(messages).toHaveLength(6);

    const [user, assistant, tool1, tool2, assistant2, tool3] = messages;
    expect(user?.role).toBe("user");
    expect(user?.content).toEqual([{ type: "text", text: "inspect the repo" }]);
    expect(user?.source).toEqual({ kind: "user" });

    expect(assistant?.role).toBe("assistant");
    expect(assistant?.content).toEqual([
      { type: "text", text: "running two checks" },
      { type: "tool-call", id: parseToolCallId("call-1"), name: "bash", arguments: '{"command":"pwd","description":"pwd"}' },
      { type: "tool-call", id: parseToolCallId("call-2"), name: "bash", arguments: '{"command":"ls","description":"ls"}' },
    ]);
    expect(assistant?.source).toEqual({ kind: "model", provider: "p", model: "m" });

    expect(tool1?.role).toBe("tool");
    if (tool1?.role === "tool") {
      expect(tool1.toolCallId).toBe("call-1");
      expect(tool1.source).toEqual({ kind: "tool", callId: "call-1" });
    }
    expect(tool2?.role).toBe("tool");
    expect(assistant2?.role).toBe("assistant");
    expect(assistant2?.content).toEqual([
      { type: "tool-call", id: parseToolCallId("call-3"), name: "bash", arguments: '{"command":"whoami","description":"whoami"}' },
    ]);
    expect(tool3?.role).toBe("tool");
  });

  it("admits base64 image parts through ctx.attachments once per unique image", async () => {
    harness = await createTestHarness();
    const admit = createImageAdmitter(harness.attachments);
    const items: TranscriptItem[] = [
      {
        type: "message",
        role: "user",
        content: [
          { type: "text", text: "look at this" },
          { type: "image", mimeType: "image/png", dataBase64: PNG_1PX },
          { type: "image", mimeType: "image/png", dataBase64: PNG_1PX },
        ],
      },
    ];
    const first = await transcriptToMessages(items, { provider: "p", model: "m" }, admit);
    const second = await transcriptToMessages(items, { provider: "p", model: "m" }, admit);

    expect(harness.attachments.saved).toHaveLength(1);
    expect(harness.attachments.saved[0]?.mediaType).toBe("image/png");
    expect(first[0]?.content[1]).toEqual(second[0]?.content[1]);
    expect(first[0]?.content[1]?.type).toBe("image");
    expect(first[0]?.content[2]?.type).toBe("image");
  });

  it("rejects image parts with ModelCallError when no attachment store is mounted", async () => {
    const admit = createImageAdmitter(undefined);
    await expect(
      transcriptToMessages(
        [{ type: "message", role: "user", content: [{ type: "image", mimeType: "image/png", dataBase64: PNG_1PX }] }],
        { provider: "p", model: "m" },
        admit,
      ),
    ).rejects.toBeInstanceOf(ModelCallError);
  });

  it("classifies image admission failures as HTTP 400 while keeping storage faults status-free", async () => {
    harness = await createTestHarness();
    const item: TranscriptItem[] = [
      { type: "message", role: "user", content: [{ type: "image", mimeType: "image/png", dataBase64: PNG_1PX }] },
    ];
    const admissionError = Object.assign(new Error("invalid raster"), { code: "INVALID_IMAGE" });
    vi.spyOn(harness.attachments, "saveImage").mockRejectedValue(admissionError);
    await expect(
      transcriptToMessages(item, { provider: "p", model: "m" }, createImageAdmitter(harness.attachments)),
    ).rejects.toMatchObject({ name: "ModelCallError", status: 400, code: "INVALID_IMAGE" });

    const storageError = Object.assign(new Error("disk full"), { code: "ATTACHMENT_WRITE_FAILED" });
    vi.spyOn(harness.attachments, "saveImage").mockRejectedValue(storageError);
    await expect(
      transcriptToMessages(item, { provider: "p", model: "m" }, createImageAdmitter(harness.attachments)),
    ).rejects.toMatchObject({ name: "ModelCallError", code: "ATTACHMENT_WRITE_FAILED", status: undefined });
  });

  it("converts prompt content blocks to a self-contained task string", async () => {
    harness = await createTestHarness();
    const imageRef = await harness.attachments.saveImage({
      data: new Uint8Array([1, 2, 3]),
      mediaType: "image/png",
      name: "shot.png",
    });
    const fileRef = { attachmentId: parseAttachmentId("b".repeat(64)), name: "notes.txt", bytes: 10 };
    const task = promptToTask(
      [
        { type: "text", text: "summarize the screenshot" },
        { type: "image", attachment: imageRef },
        { type: "file", attachment: fileRef },
      ],
      harness.attachments,
    );
    expect(task).toBe(
      `summarize the screenshot\n\n[image attachment: /tmp/attachments/${imageRef.attachmentId}.png]\n\n[file attachment: notes.txt]`,
    );
  });

  it("assembles streamed text and tool-call deltas, ignoring stragglers after block-end", async () => {
    const response = await collectModelResponse(
      fromChunks([
        { type: "block-start", index: 0, blockType: "text" },
        { type: "text-delta", index: 0, text: "hel" },
        { type: "text-delta", index: 0, text: "lo" },
        { type: "block-end", index: 0, block: { type: "text", text: "hello" } },
        { type: "text-delta", index: 0, text: "IGNORED" },
        { type: "block-start", index: 1, blockType: "tool-call" },
        { type: "tool-call-delta", index: 1, id: parseToolCallId("c1"), name: "bash", argumentsDelta: '{"command":"ec' },
        { type: "tool-call-delta", index: 1, id: parseToolCallId("c1"), argumentsDelta: 'ho hi","description":"hi"}' },
        { type: "usage", usage: { inputTokens: 120, outputTokens: 30, cacheReadTokens: 80, cacheWriteTokens: 10 } },
        { type: "finish", reason: { kind: "tool-calls" } },
      ]),
      new AbortController().signal,
    );

    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "message", role: "assistant", content: "hello" },
      { type: "tool_call", callId: parseToolCallId("c1"), name: "bash", arguments: '{"command":"echo hi","description":"hi"}' },
    ]);
    expect(response.usage).toEqual({
      inputTokens: 210,
      cachedInputTokens: 80,
      cacheWriteTokens: 10,
      outputTokens: 30,
    });
  });

  it("uses DSH totalTokens for exact prompt context size when present", () => {
    expect(
      dshUsageToSubzero({ inputTokens: 20, outputTokens: 15, cacheReadTokens: 100, totalTokens: 135 }),
    ).toEqual({
      inputTokens: 120,
      cachedInputTokens: 100,
      cacheWriteTokens: 0,
      outputTokens: 15,
    });
  });

  it("marks max-tokens streams incomplete and drops unsafe partial tool calls", async () => {
    const response = await collectModelResponse(
      fromChunks([
        { type: "block-end", index: 0, block: { type: "text", text: "partial answer" } },
        { type: "tool-call-delta", index: 1, id: parseToolCallId("c1"), name: "bash", argumentsDelta: '{"command":"unfin' },
        { type: "usage", usage: { inputTokens: 10, outputTokens: 50 } },
        { type: "finish", reason: { kind: "max-tokens" } },
      ]),
      new AbortController().signal,
    );
    expect(response.type).toBe("incomplete");
    expect(response.items).toEqual([{ type: "message", role: "assistant", content: "partial answer" }]);
  });

  it("throws ModelCallError with HTTP status on terminal error finish chunks", async () => {
    const failure = { message: "invalid transcript shape", code: "INVALID_REQUEST", status: 400 };
    await expect(
      collectModelResponse(
        fromChunks([{ type: "finish", reason: { kind: "error", failure } }]),
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({
      name: "ModelCallError",
      status: 400,
      code: "INVALID_REQUEST",
      message: "invalid transcript shape",
    });
  });
});
