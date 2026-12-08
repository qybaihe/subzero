import { ModelCallError } from "@subzero/core";
import { describe, expect, it } from "vitest";
import { postModelRequest, readModelPayload } from "../src/http.js";
import { parseSseStream } from "../src/sse.js";

describe("postModelRequest retries", () => {
  const requestOptions = {
    endpoint: "http://127.0.0.1:9999/v1/chat/completions",
    headers: {},
    body: { model: "mock" },
  };

  it("retries transient HTTP 503 then succeeds", async () => {
    let attempts = 0;
    const response = await postModelRequest({
      ...requestOptions,
      signal: new AbortController().signal,
      maxRetries: 2,
      retryBaseMs: 1,
      fetchImpl: async () => {
        attempts += 1;
        return attempts === 1
          ? new Response("upstream busy", { status: 503 })
          : new Response("{}", { status: 200 });
      },
    });
    expect(attempts).toBe(2);
    expect(response.status).toBe(200);
  });

  it("retries network errors up to maxRetries and then throws ModelCallError", async () => {
    let attempts = 0;
    await expect(
      postModelRequest({
        ...requestOptions,
        signal: new AbortController().signal,
        maxRetries: 2,
        retryBaseMs: 1,
        fetchImpl: async () => {
          attempts += 1;
          throw new TypeError("fetch failed");
        },
      }),
    ).rejects.toBeInstanceOf(ModelCallError);
    expect(attempts).toBe(3);
  });

  it.each([400, 401, 403, 404, 422])("does not retry non-retryable HTTP %i", async (status) => {
    let attempts = 0;
    const startedAt = performance.now();
    await expect(
      postModelRequest({
        ...requestOptions,
        signal: new AbortController().signal,
        maxRetries: 3,
        retryBaseMs: 100,
        fetchImpl: async () => {
          attempts += 1;
          return new Response(JSON.stringify({ error: "bad request" }), { status });
        },
      }),
    ).rejects.toMatchObject({ status });
    expect(attempts).toBe(1);
    expect(performance.now() - startedAt).toBeLessThan(50);
  });

  it("honors integer Retry-After seconds on 429 capped at 30s", async () => {
    let attempts = 0;
    const startedAt = performance.now();
    await postModelRequest({
      ...requestOptions,
      signal: new AbortController().signal,
      maxRetries: 1,
      retryBaseMs: 50,
      fetchImpl: async () => {
        attempts += 1;
        return attempts === 1
          ? new Response("slow down", { status: 429, headers: { "retry-after": "1" } })
          : new Response("{}", { status: 200 });
      },
    });
    expect(attempts).toBe(2);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(900);
  });

  it("aborts backoff sleep immediately when the signal aborts", async () => {
    const controller = new AbortController();
    const startedAt = performance.now();
    const pending = postModelRequest({
      ...requestOptions,
      signal: controller.signal,
      maxRetries: 3,
      retryBaseMs: 5_000,
      fetchImpl: async () => new Response("busy", { status: 503 }),
    });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toThrow(/aborted/i);
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it("does not retry a network error after the signal aborted", async () => {
    const controller = new AbortController();
    let attempts = 0;
    await expect(
      postModelRequest({
        ...requestOptions,
        signal: controller.signal,
        maxRetries: 3,
        retryBaseMs: 1,
        fetchImpl: async () => {
          attempts += 1;
          controller.abort();
          throw new DOMException("The operation was aborted.", "AbortError");
        },
      }),
    ).rejects.toThrow(/aborted/i);
    expect(attempts).toBe(1);
  });
});

describe("SSE idle timeout", () => {
  it("cancels the reader and throws STREAM_IDLE_TIMEOUT when no chunk arrives in time", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: {\"ok\":true}\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const iterator = parseSseStream(stream, new AbortController().signal, 25);
    await expect(iterator.next()).resolves.toEqual({ value: { data: '{"ok":true}' }, done: false });
    await expect(iterator.next()).rejects.toMatchObject({
      name: "ModelCallError",
      code: "STREAM_IDLE_TIMEOUT",
      message: "Model SSE stream idle timeout after 25ms",
    });
    expect(cancelled).toBe(true);
  });

  it("resets the idle timer on each chunk and completes cleanly", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        const values = ["a", "b", "c"];
        const pushNext = (): void => {
          const value = values.shift();
          if (value === undefined) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(`data: ${value}\n\n`));
          setTimeout(pushNext, 15);
        };
        setTimeout(pushNext, 15);
      },
    });
    const events = [];
    for await (const event of parseSseStream(stream, new AbortController().signal, 60)) {
      events.push(event.data);
    }
    expect(events).toEqual(["a", "b", "c"]);
  });

  it("threads idleTimeoutMs through readModelPayload", async () => {
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start() {},
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
    const payload = await readModelPayload(response, new AbortController().signal, 20);
    expect(payload.kind).toBe("sse");
    if (payload.kind === "sse") {
      await expect(payload.events.next()).rejects.toMatchObject({ code: "STREAM_IDLE_TIMEOUT" });
    }
  });
});
