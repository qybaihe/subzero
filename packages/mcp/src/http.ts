import { ModelCallError } from "@subzero/core";
import { parseSseStream } from "./sse.js";
import type { SseEvent } from "./sse.js";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type ModelPayload =
  | { readonly kind: "json"; readonly value: unknown }
  | { readonly kind: "sse"; readonly events: AsyncGenerator<SseEvent> };

const MAX_ERROR_BODY_CHARS = 8_192;

export async function postModelRequest(options: {
  readonly endpoint: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly signal: AbortSignal;
  readonly fetchImpl?: FetchLike;
}): Promise<Response> {
  const doFetch = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(options.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...options.headers,
      },
      body: JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal.aborted) {
      throw new ModelCallError("Model API request aborted", { cause: error });
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new ModelCallError(`Model API request to ${options.endpoint} failed: ${detail}`, { cause: error });
  }

  if (!response.ok) {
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
  return response;
}

export async function readModelPayload(response: Response, signal: AbortSignal): Promise<ModelPayload> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/event-stream")) {
    if (response.body === null) {
      throw new ModelCallError("Model API returned an empty SSE stream");
    }
    return { kind: "sse", events: parseSseStream(response.body, signal) };
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    throw new ModelCallError("Model API returned invalid JSON", { cause: error });
  }
  return { kind: "json", value };
}
