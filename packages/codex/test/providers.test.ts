import { describe, expect, it } from "vitest";
import { BASH_TOOL_SCHEMA } from "@subzero/core";
import type { ModelRequest, TranscriptItem } from "@subzero/core";
import { resolveModelConfig } from "../src/config.js";
import {
  buildAnthropicRequestBody,
  buildOpenAiRequestBody,
  parseAnthropicResponse,
  parseOpenAiResponse,
  toAnthropicMessages,
} from "../src/providers.js";

const baseRequest: ModelRequest = {
  systemPrompt: "system",
  items: [
    { type: "message", role: "user", content: "inspect" },
    { type: "tool_call", callId: "c1", name: "bash", arguments: '{"command":"ls","description":"list"}' },
    { type: "tool_result", callId: "c1", output: "file.ts\n[exit 0, 0.1s]" },
    { type: "message", role: "assistant", content: [{ type: "text", text: "found file.ts" }] },
  ],
  tools: [BASH_TOOL_SCHEMA],
  signal: new AbortController().signal,
};

describe("OpenAI Responses provider", () => {
  it("serializes transcript items and parses function calls with cached usage", () => {
    const config = resolveModelConfig({
      modelOverride: "gpt-5.1",
      env: { OPENAI_API_KEY: "sk-test" },
      fileConfig: { providers: new Map() },
    });
    const body = buildOpenAiRequestBody(config, baseRequest);
    expect(body.model).toBe("gpt-5.1");
    expect(body.instructions).toBe("system");
    expect(body.input).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "inspect" }] },
      { type: "function_call", call_id: "c1", name: "bash", arguments: '{"command":"ls","description":"list"}' },
      { type: "function_call_output", call_id: "c1", output: "file.ts\n[exit 0, 0.1s]" },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "found file.ts" }] },
    ]);

    const parsed = parseOpenAiResponse({
      status: "completed",
      output: [
        { type: "reasoning", summary: [] },
        { type: "function_call", call_id: "c2", name: "bash", arguments: '{"command":"pwd","description":"cwd"}' },
      ],
      usage: { input_tokens: 500, output_tokens: 40, input_tokens_details: { cached_tokens: 120 } },
    });
    expect(parsed.type).toBe("completed");
    expect(parsed.usage).toEqual({
      inputTokens: 500,
      cachedInputTokens: 120,
      cacheWriteTokens: 0,
      outputTokens: 40,
    });
    expect(parsed.items).toEqual([
      { type: "tool_call", callId: "c2", name: "bash", arguments: '{"command":"pwd","description":"cwd"}' },
    ]);
  });

  it("maps incomplete and refusal responses", () => {
    expect(
      parseOpenAiResponse({ status: "incomplete", output: [{ type: "message", content: [{ type: "output_text", text: "partial" }] }] }).type,
    ).toBe("incomplete");
    const refusal = parseOpenAiResponse({
      status: "completed",
      output: [{ type: "message", content: [{ type: "refusal", refusal: "cannot help" }] }],
    });
    expect(refusal).toMatchObject({ type: "refusal", reason: "cannot help" });
  });
});

describe("Anthropic Messages provider", () => {
  it("merges consecutive user blocks around tool results and parses tool_use input objects", () => {
    const items: TranscriptItem[] = [
      { type: "message", role: "user", content: "run ls" },
      { type: "tool_call", callId: "t1", name: "bash", arguments: '{"command":"ls","description":"list"}' },
      { type: "tool_result", callId: "t1", output: "ok" },
      { type: "message", role: "user", content: "[harness] turn 1" },
    ];
    const messages = toAnthropicMessages(items);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toEqual({
      role: "user",
      content: [{ type: "text", text: "run ls" }],
    });
    expect(messages[1]?.role).toBe("assistant");
    expect(messages[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", content: "ok" },
        { type: "text", text: "[harness] turn 1" },
      ],
    });
  });

  it("builds Anthropic requests and maps cache usage, max_tokens, and refusals", () => {
    const config = resolveModelConfig({
      modelOverride: "claude-sonnet-4-5",
      env: { ANTHROPIC_API_KEY: "sk-ant" },
      fileConfig: { providers: new Map() },
    });
    const body = buildAnthropicRequestBody(config, baseRequest);
    expect(body.system).toBe("system");
    const messages = toAnthropicMessages(baseRequest.items);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(body.messages).toEqual(messages);

    const truncated = parseAnthropicResponse({
      stop_reason: "max_tokens",
      content: [{ type: "text", text: "partial" }],
      usage: { input_tokens: 80, output_tokens: 100, cache_read_input_tokens: 30, cache_creation_input_tokens: 10 },
    });
    expect(truncated.type).toBe("incomplete");
    expect(truncated.usage).toEqual({
      inputTokens: 80,
      cachedInputTokens: 30,
      cacheWriteTokens: 10,
      outputTokens: 100,
    });

    const toolUse = parseAnthropicResponse({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "toolu_1", name: "bash", input: { command: "ls", description: "list" } }],
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    expect(toolUse.items).toEqual([
      { type: "tool_call", callId: "toolu_1", name: "bash", arguments: '{"command":"ls","description":"list"}' },
    ]);
  });
});
