import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ModelCallError, BASH_TOOL_SCHEMA } from "@subzero/core";
import type { TranscriptItem } from "@subzero/core";
import { z } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import {
  callAnthropic,
  callOpenAiChat,
  callOpenAiResponses,
  parseEnvConfig,
  resolveModelConfig,
  toAnthropicMessages,
  toChatMessages,
} from "../src/index.js";
import type { ResolvedModelConfig } from "../src/index.js";

interface CapturedRequest {
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: unknown;
}

describe("providers", () => {
  const servers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const close of servers.splice(0)) {
      await close();
    }
  });

  const startServer = async (
    handler: (req: CapturedRequest, res: ServerResponse) => void,
  ): Promise<{ baseUrl: string; requests: CapturedRequest[] }> => {
    const requests: CapturedRequest[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const captured: CapturedRequest = {
          url: req.url ?? "",
          headers: req.headers,
          body: raw.length > 0 ? JSON.parse(raw) : undefined,
        };
        requests.push(captured);
        handler(captured, res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("expected TCP server address");
    }
    servers.push(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    );
    return { baseUrl: `http://127.0.0.1:${address.port}`, requests };
  };

  const ResponsesRequestSchema = z.object({
    instructions: z.string(),
    input: z.array(z.unknown()),
  });

  const configFor = (baseUrl: string, provider: "openai-chat" | "openai-responses" | "anthropic", stream: boolean): ResolvedModelConfig =>
    resolveModelConfig(
      parseEnvConfig({
        SUBZERO_PROVIDER: provider,
        SUBZERO_API_BASE: baseUrl,
        SUBZERO_API_KEY: "test-key",
        SUBZERO_MODEL: "test-model",
        SUBZERO_STREAM: stream ? "true" : "false",
      }),
    );

  const transcript: TranscriptItem[] = [
    { type: "message", role: "user", content: "inspect this" },
    { type: "message", role: "assistant", content: "running bash" },
    { type: "tool_call", callId: "call_1", name: "bash", arguments: '{"command":"ls","description":"list"}' },
    { type: "tool_result", callId: "call_1", output: "file.txt\n[exit 0, 0.0s]" },
    {
      type: "message",
      role: "user",
      content: [
        { type: "text", text: "look at screenshot" },
        { type: "image", mimeType: "image/png", dataBase64: "aGVsbG8=" },
      ],
    },
  ];

  it("coalesces assistant text + tool calls for OpenAI Chat and converts base64 images", () => {
    const messages = toChatMessages("sys", transcript);
    expect(messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "inspect this" },
      {
        role: "assistant",
        content: "running bash",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "bash", arguments: '{"command":"ls","description":"list"}' } },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "file.txt\n[exit 0, 0.0s]" },
      {
        role: "user",
        content: [
          { type: "text", text: "look at screenshot" },
          { type: "image_url", image_url: { url: "data:image/png;base64,aGVsbG8=" } },
        ],
      },
    ]);
  });

  it("keeps OpenAI Chat assistant tool_calls adjacent to tool results when edited text follows a tool_call", () => {
    const edited: TranscriptItem[] = [
      { type: "message", role: "user", content: "check" },
      { type: "tool_call", callId: "toolu_1", name: "bash", arguments: '{"command":"ls","description":"ls"}' },
      { type: "message", role: "assistant", content: "I will check" },
      { type: "tool_result", callId: "toolu_1", output: "file.txt" },
    ];
    const messages = toChatMessages("sys", edited);
    expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(messages[2]).toEqual({
      role: "assistant",
      content: "I will check",
      tool_calls: [
        { id: "toolu_1", type: "function", function: { name: "bash", arguments: '{"command":"ls","description":"ls"}' } },
      ],
    });
  });

  it("groups interleaved tool results and assistant text into one OpenAI Chat tool turn", () => {
    const edited: TranscriptItem[] = [
      { type: "message", role: "user", content: "run both" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: "{}" },
      { type: "tool_call", callId: "c2", name: "bash", arguments: "{}" },
      { type: "tool_result", callId: "c1", output: "one" },
      { type: "message", role: "assistant", content: "halfway" },
      { type: "tool_result", callId: "c2", output: "two" },
    ];
    const messages = toChatMessages("sys", edited);
    expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "tool", "tool"]);
    expect(messages[2]).toMatchObject({ role: "assistant", content: "halfway" });
  });

  it("parses non-streaming OpenAI Chat JSON responses", async () => {
    const mock = await startServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  { id: "c1", type: "function", function: { name: "bash", arguments: '{"command":"pwd","description":"pwd"}' } },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 15, prompt_tokens_details: { cached_tokens: 80 } },
        }),
      );
    });
    const response = await callOpenAiChat(configFor(mock.baseUrl, "openai-chat", false), {
      systemPrompt: "sys",
      items: [{ type: "message", role: "user", content: "hi" }],
      tools: [BASH_TOOL_SCHEMA],
      signal: new AbortController().signal,
    });
    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "tool_call", callId: "c1", name: "bash", arguments: '{"command":"pwd","description":"pwd"}' },
    ]);
    expect(response.usage).toEqual({ inputTokens: 120, cachedInputTokens: 80, cacheWriteTokens: 0, outputTokens: 15 });
    expect(mock.requests[0]?.headers.authorization).toBe("Bearer test-key");
  });

  it("parses streaming OpenAI Chat SSE chunks with split tool calls and final usage", async () => {
    const mock = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const chunks = [
        { choices: [{ delta: { content: "Hel" }, finish_reason: null }] },
        { choices: [{ delta: { content: "lo" }, finish_reason: null }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "bash", arguments: '{"com' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'mand":"ls","description":"ls"}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 50, completion_tokens: 12 } },
      ];
      for (const chunk of chunks) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });
    const response = await callOpenAiChat(configFor(mock.baseUrl, "openai-chat", true), {
      systemPrompt: "sys",
      items: [{ type: "message", role: "user", content: "hi" }],
      tools: [BASH_TOOL_SCHEMA],
      signal: new AbortController().signal,
    });
    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "message", role: "assistant", content: "Hello" },
      { type: "tool_call", callId: "c1", name: "bash", arguments: '{"command":"ls","description":"ls"}' },
    ]);
    expect(response.usage.inputTokens).toBe(50);
  });

  it("accepts null OpenAI Chat SSE tool-call id/name and never concatenates repeated ids or names", async () => {
    const mock = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const chunks = [
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "bash", arguments: "" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: null, function: { name: null, arguments: "{}" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "bash", arguments: "" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 1, id: null, function: null }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 1, id: "call_2", function: { name: "bash", arguments: "{}" } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ];
      for (const chunk of chunks) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });
    const response = await callOpenAiChat(configFor(mock.baseUrl, "openai-chat", true), {
      systemPrompt: "sys",
      items: [{ type: "message", role: "user", content: "hi" }],
      tools: [BASH_TOOL_SCHEMA],
      signal: new AbortController().signal,
    });
    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "tool_call", callId: "call_1", name: "bash", arguments: "{}" },
      { type: "tool_call", callId: "call_2", name: "bash", arguments: "{}" },
    ]);
  });

  it("throws ModelCallError with status and body on non-2xx responses", async () => {
    const mock = await startServer((_req, res) => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid transcript edit" } }));
    });
    await expect(
      callOpenAiChat(configFor(mock.baseUrl, "openai-chat", false), {
        systemPrompt: "sys",
        items: [{ type: "message", role: "user", content: "hi" }],
        tools: [BASH_TOOL_SCHEMA],
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      name: "ModelCallError",
      status: 400,
      body: expect.stringContaining("invalid transcript edit"),
    });
    expect(mock.requests).toHaveLength(1);
  });

  it("retries transient 502 across all three providers using env retry settings", async () => {
    for (const provider of ["openai-chat", "openai-responses", "anthropic"] as const) {
      const mock = await startServer((_req, res) => {
        res.writeHead(502, { "content-type": "text/plain" });
        res.end("bad gateway");
      });
      const config = resolveModelConfig(
        parseEnvConfig({
          SUBZERO_PROVIDER: provider,
          SUBZERO_API_BASE: mock.baseUrl,
          SUBZERO_API_KEY: "test-key",
          SUBZERO_MODEL: "test-model",
          SUBZERO_MAX_RETRIES: "1",
          SUBZERO_RETRY_BASE_MS: "5",
        }),
      );
      const call =
        provider === "openai-chat"
          ? callOpenAiChat
          : provider === "openai-responses"
            ? callOpenAiResponses
            : callAnthropic;
      await expect(
        call(config, {
          systemPrompt: "sys",
          items: [{ type: "message", role: "user", content: "hi" }],
          tools: [BASH_TOOL_SCHEMA],
          signal: new AbortController().signal,
        }),
      ).rejects.toMatchObject({ status: 502 });
      expect(mock.requests).toHaveLength(2);
    }
  });

  it("fails an idle SSE stream with STREAM_IDLE_TIMEOUT after SUBZERO_STREAM_IDLE_TIMEOUT_MS", async () => {
    const mock = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "partial" } }] })}\n\n`);
    });
    const config = resolveModelConfig(
      parseEnvConfig({
        SUBZERO_PROVIDER: "openai-chat",
        SUBZERO_API_BASE: mock.baseUrl,
        SUBZERO_API_KEY: "test-key",
        SUBZERO_MODEL: "test-model",
        SUBZERO_STREAM: "true",
        SUBZERO_STREAM_IDLE_TIMEOUT_MS: "30",
      }),
    );
    await expect(
      callOpenAiChat(config, {
        systemPrompt: "sys",
        items: [{ type: "message", role: "user", content: "hi" }],
        tools: [BASH_TOOL_SCHEMA],
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      name: "ModelCallError",
      code: "STREAM_IDLE_TIMEOUT",
      message: "Model SSE stream idle timeout after 30ms",
    });
  });

  it("parses OpenAI Responses SSE events", async () => {
    const mock = await startServer((req, res) => {
      expect(req.url).toBe("/v1/responses");
      res.writeHead(200, { "content-type": "text/event-stream" });
      const events = [
        { type: "response.created", response: { status: "in_progress" } },
        { type: "response.output_text.delta", delta: "Done " },
        { type: "response.output_text.delta", delta: "now" },
        {
          type: "response.output_item.done",
          item: { type: "function_call", call_id: "fc_1", name: "bash", arguments: '{"command":"true","description":"ok"}' },
        },
        {
          type: "response.completed",
          response: {
            status: "completed",
            output: [
              { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done now" }] },
              { type: "function_call", call_id: "fc_1", name: "bash", arguments: '{"command":"true","description":"ok"}' },
            ],
            usage: { input_tokens: 200, output_tokens: 30, input_tokens_details: { cached_tokens: 100 } },
          },
        },
      ];
      for (const event of events) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\r\n\r\n`);
      }
      res.end();
    });
    const response = await callOpenAiResponses(configFor(mock.baseUrl, "openai-responses", true), {
      systemPrompt: "sys",
      items: transcript,
      tools: [BASH_TOOL_SCHEMA],
      signal: new AbortController().signal,
    });
    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "message", role: "assistant", content: "Done now" },
      { type: "tool_call", callId: "fc_1", name: "bash", arguments: '{"command":"true","description":"ok"}' },
    ]);
    expect(response.usage).toEqual({ inputTokens: 200, cachedInputTokens: 100, cacheWriteTokens: 0, outputTokens: 30 });
    const sent = ResponsesRequestSchema.parse(mock.requests[0]?.body);
    expect(sent.instructions).toBe("sys");
    expect(sent.input).toHaveLength(5);
  });

  it("groups Anthropic assistant tool_use and user tool_result blocks with alternating roles", () => {
    const messages = toAnthropicMessages(transcript);
    expect(messages).toEqual([
      { role: "user", content: "inspect this" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "running bash" },
          { type: "tool_use", id: "call_1", name: "bash", input: { command: "ls", description: "list" } },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "call_1", content: "file.txt\n[exit 0, 0.0s]" },
          { type: "text", text: "look at screenshot" },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "aGVsbG8=" } },
        ],
      },
    ]);
  });

  it("merges consecutive Anthropic user text and image messages into a single user message", () => {
    const messages = toAnthropicMessages([
      { type: "message", role: "user", content: "text" },
      {
        type: "message",
        role: "user",
        content: [{ type: "image", mimeType: "image/png", dataBase64: "aGVsbG8=" }],
      },
      { type: "message", role: "user", content: "after image" },
    ]);
    expect(messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "text" },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "aGVsbG8=" } },
          { type: "text", text: "after image" },
        ],
      },
    ]);
  });

  it("parses Anthropic SSE streams and sums cache tokens into total inputTokens", async () => {
    const mock = await startServer((req, res) => {
      expect(req.url).toBe("/v1/messages");
      expect(req.headers["x-api-key"]).toBe("test-key");
      expect(req.headers["anthropic-version"]).toBe("2023-06-01");
      res.writeHead(200, { "content-type": "text/event-stream" });
      const events = [
        {
          type: "message_start",
          message: { usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 400, cache_creation_input_tokens: 50 } },
        },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Checking" } },
        { type: "content_block_stop", index: 0 },
        { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu_1", name: "bash", input: {} } },
        { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"command":"ls",' } },
        { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"description":"ls"}' } },
        { type: "content_block_stop", index: 1 },
        { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 42 } },
        { type: "message_stop" },
      ];
      for (const event of events) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
    const response = await callAnthropic(configFor(mock.baseUrl, "anthropic", true), {
      systemPrompt: "sys",
      items: transcript,
      tools: [BASH_TOOL_SCHEMA],
      signal: new AbortController().signal,
    });
    expect(response.type).toBe("completed");
    expect(response.items).toEqual([
      { type: "message", role: "assistant", content: "Checking" },
      { type: "tool_call", callId: "tu_1", name: "bash", arguments: '{"command":"ls","description":"ls"}' },
    ]);
    expect(response.usage).toEqual({
      inputTokens: 550,
      cachedInputTokens: 400,
      cacheWriteTokens: 50,
      outputTokens: 42,
    });
  });
});
