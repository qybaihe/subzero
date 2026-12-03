import { ModelCallError } from "@subzero/core";
import { fauxAssistantMessage, fauxToolCall, type Model } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { extractHttpStatus, toModelResponse, toPiMessages, toTokenUsage } from "../src/transcript-map.js";

const model: Model<"anthropic-messages"> = {
  id: "claude-opus-5-5",
  name: "Claude Opus 5.5",
  api: "anthropic-messages",
  provider: "anthropic",
  baseUrl: "https://api.anthropic.com",
  reasoning: true,
  input: ["text", "image"],
  cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  contextWindow: 200_000,
  maxTokens: 16_384,
};

describe("transcript-map", () => {
  it("maps Pi usage fields including cache tokens and dollar cost into Subzero TokenUsage", () => {
    expect(
      toTokenUsage({
        input: 1_200,
        output: 340,
        cacheRead: 800,
        cacheWrite: 150,
        totalTokens: 1_540,
        cost: { input: 0.0024, output: 0.00272, cacheRead: 0.0004, cacheWrite: 0.000375, total: 0.005895 },
      }),
    ).toEqual({
      inputTokens: 2_150,
      cachedInputTokens: 800,
      cacheWriteTokens: 150,
      outputTokens: 340,
      costUsd: 0.005895,
    });
  });

  it("counts cached read and cache write tokens in total inputTokens because Pi usage.input is uncached-only", () => {
    expect(
      toTokenUsage({
        input: 120,
        output: 50,
        cacheRead: 148_000,
        cacheWrite: 1_000,
        totalTokens: 149_170,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.12 },
      }),
    ).toEqual({
      inputTokens: 149_120,
      cachedInputTokens: 148_000,
      cacheWriteTokens: 1_000,
      outputTokens: 50,
      costUsd: 0.12,
    });
  });

  it("groups assistant text and consecutive tool calls into one Pi assistant message before tool results", () => {
    const messages = toPiMessages(
      [
        { type: "message", role: "user", content: "inspect" },
        { type: "message", role: "assistant", content: "Running two commands." },
        { type: "tool_call", callId: "c1", name: "bash", arguments: JSON.stringify({ command: "ls", description: "List" }) },
        {
          type: "tool_call",
          callId: "c2",
          name: "bash",
          arguments: JSON.stringify({ command: "pwd", description: "Print cwd" }),
        },
        { type: "tool_result", callId: "c1", output: "file.ts\n[exit 0, 0.0s]" },
        { type: "tool_result", callId: "c2", output: "/work\n[exit 0, 0.0s]" },
      ],
      model,
      () => 1_700_000_000_000,
    );

    expect(messages).toHaveLength(4);
    const assistant = messages[1];
    expect(assistant?.role).toBe("assistant");
    if (assistant?.role !== "assistant") {
      throw new Error("expected assistant message");
    }
    expect(assistant.provider).toBe("anthropic");
    expect(assistant.api).toBe("anthropic-messages");
    expect(assistant.model).toBe("claude-opus-5-5");
    expect(assistant.stopReason).toBe("toolUse");
    expect(assistant.content).toEqual([
      { type: "text", text: "Running two commands." },
      { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls", description: "List" } },
      { type: "toolCall", id: "c2", name: "bash", arguments: { command: "pwd", description: "Print cwd" } },
    ]);
    expect(messages[2]).toMatchObject({ role: "toolResult", toolCallId: "c1", toolName: "bash", isError: false });
    expect(messages[3]).toMatchObject({ role: "toolResult", toolCallId: "c2", toolName: "bash", isError: false });
  });

  it("merges assistant messages interleaved after tool calls into the same toolUse message before tool results", () => {
    const messages = toPiMessages(
      [
        { type: "message", role: "user", content: "inspect" },
        { type: "message", role: "assistant", content: "Before call." },
        {
          type: "tool_call",
          callId: "c1",
          name: "bash",
          arguments: JSON.stringify({ command: "pwd", description: "Print cwd" }),
        },
        { type: "message", role: "assistant", content: "Interleaved note." },
        {
          type: "tool_call",
          callId: "c2",
          name: "bash",
          arguments: JSON.stringify({ command: "ls", description: "List files" }),
        },
        { type: "message", role: "assistant", content: [{ type: "text", text: "Second note." }] },
        { type: "tool_result", callId: "c1", output: "/work\n[exit 0, 0.0s]" },
        { type: "tool_result", callId: "c2", output: "file.ts\n[exit 0, 0.0s]" },
        { type: "message", role: "assistant", content: "All done." },
      ],
      model,
      () => 1_700_000_000_000,
    );

    expect(messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "toolResult",
      "toolResult",
      "assistant",
    ]);
    const assistant = messages[1];
    if (assistant?.role !== "assistant") {
      throw new Error("expected assistant message");
    }
    expect(assistant.stopReason).toBe("toolUse");
    expect(assistant.content).toEqual([
      { type: "text", text: "Before call." },
      { type: "text", text: "Interleaved note." },
      { type: "text", text: "Second note." },
      { type: "toolCall", id: "c1", name: "bash", arguments: { command: "pwd", description: "Print cwd" } },
      { type: "toolCall", id: "c2", name: "bash", arguments: { command: "ls", description: "List files" } },
    ]);
    expect(messages[2]).toMatchObject({ role: "toolResult", toolCallId: "c1" });
    expect(messages[3]).toMatchObject({ role: "toolResult", toolCallId: "c2" });
    expect(messages[4]).toMatchObject({ role: "assistant", stopReason: "stop", content: [{ type: "text", text: "All done." }] });
  });

  it("converts user image content parts into Pi image blocks", () => {
    const messages = toPiMessages(
      [
        {
          type: "message",
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image", mimeType: "image/png", dataBase64: "aGVsbG8=" },
          ],
        },
      ],
      model,
    );
    expect(messages[0]).toMatchObject({
      role: "user",
      content: [
        { type: "text", text: "look" },
        { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
      ],
    });
  });

  it("maps assistant messages into completed, incomplete, and error ModelResponses", () => {
    const completed = toModelResponse(
      fauxAssistantMessage([fauxToolCall("bash", { command: "true", description: "noop" }, { id: "t1" })]),
    );
    expect(completed.type).toBe("completed");
    expect(completed.items).toEqual([
      {
        type: "tool_call",
        callId: "t1",
        name: "bash",
        arguments: JSON.stringify({ command: "true", description: "noop" }),
      },
    ]);

    const incomplete = toModelResponse(fauxAssistantMessage("cut off", { stopReason: "length" }));
    expect(incomplete.type).toBe("incomplete");

    expect(() => toModelResponse(fauxAssistantMessage("", { stopReason: "error", errorMessage: "OpenAI API error (400): bad transcript" }))).toThrow(
      ModelCallError,
    );
    try {
      toModelResponse(fauxAssistantMessage("", { stopReason: "error", errorMessage: "400: invalid request" }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ModelCallError);
      if (error instanceof ModelCallError) {
        expect(error.status).toBe(400);
      }
    }
  });

  it("extracts HTTP status codes from Pi provider error formats", () => {
    expect(extractHttpStatus("400: bad request")).toBe(400);
    expect(extractHttpStatus("Anthropic API error (429): rate limited")).toBe(429);
    expect(extractHttpStatus("socket hang up")).toBeUndefined();
  });
});
