import { ModelCallError } from "@subzero/core";
import { DEFAULT_MAX_RETRIES, DEFAULT_RETRY_BASE_MS } from "./config.js";
import { parseSseStream } from "./sse.js";
import type { SseEvent } from "./sse.js";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type ModelPayload =
  | { readonly kind: "json"; readonly value: unknown }
  | { readonly kind: "sse"; readonly events: AsyncGenerator<SseEvent> };

const MAX_ERROR_BODY_CHARS = 8_192;
const MAX_RETRY_AFTER_MS = 30_000;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function retryDelayMs(response: Response, attempt: number, retryBaseMs: number): number {
  if (response.status === 429 || response.status === 503) {
    const raw = response.headers.get("retry-after")?.trim();
    if (raw !== undefined && /^\d+$/.test(raw)) {
      return Math.min(Number.parseInt(raw, 10) * 1_000, MAX_RETRY_AFTER_MS);
    }
  }
  return retryBaseMs * 2 ** attempt;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new ModelCallError("Model API request aborted"));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new ModelCallError("Model API request aborted"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function postModelRequest(options: {
  readonly endpoint: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly signal: AbortSignal;
  readonly fetchImpl?: FetchLike;
  readonly maxRetries?: number;
  readonly retryBaseMs?: number;
}): Promise<Response> {
  const doFetch = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const retryBaseMs = options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS;
  const serializedBody = JSON.stringify(options.body);

  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await doFetch(options.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...options.headers,
        },
        body: serializedBody,
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal.aborted) {
        throw new ModelCallError("Model API request aborted", { cause: error });
      }
      if (attempt >= maxRetries) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new ModelCallError(`Model API request to ${options.endpoint} failed: ${detail}`, { cause: error });
      }
      await sleep(retryBaseMs * 2 ** attempt, options.signal);
      continue;
    }

    if (response.ok) {
      return response;
    }

    if (attempt < maxRetries && RETRYABLE_STATUSES.has(response.status)) {
      const delayMs = retryDelayMs(response, attempt, retryBaseMs);
      await response.body?.cancel().catch(() => undefined);
      await sleep(delayMs, options.signal);
      continue;
    }

    let body = "";
    try {
      body = (await response.text()).slice(0, MAX_ERROR_BODY_CHARS);
    } catch {
      body = "";
    }
    const detail = body.trim().length > 0 ? body : response.statusText;
    throw new ModelCallError(`Model API HTTP ${response.status}: ${detail}`, {
      status: response.status,
      body,
    });
  }
}

export async function readModelPayload(
  response: Response,
  signal: AbortSignal,
  idleTimeoutMs?: number,
): Promise<ModelPayload> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/event-stream")) {
    if (response.body === null) {
      throw new ModelCallError("Model API returned an empty SSE stream");
    }
    return { kind: "sse", events: parseSseStream(response.body, signal, idleTimeoutMs) };
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    throw new ModelCallError("Model API returned invalid JSON", { cause: error });
  }
  return { kind: "json", value };
}
