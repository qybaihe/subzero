import { ModelCallError } from "@subzero/core";

export interface SseEvent {
  readonly event?: string;
  readonly data: string;
}

function parseSseBlock(block: string): SseEvent | undefined {
  let event: string | undefined;
  const dataLines: string[] = [];
  for (const rawLine of block.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0 || line.startsWith(":")) {
      continue;
    }
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }
    if (field === "event") {
      event = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }
  if (dataLines.length === 0) {
    return undefined;
  }
  return {
    ...(event === undefined ? {} : { event }),
    data: dataLines.join("\n"),
  };
}

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  idleTimeoutMs?: number,
): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let idleError: ModelCallError | undefined;
  const clearIdleTimer = (): void => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
  };
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return;
      }
      let readResult: Promise<{ readonly value?: Uint8Array; readonly done: boolean }>;
      if (idleTimeoutMs !== undefined && idleTimeoutMs > 0) {
        const timeoutMs = idleTimeoutMs;
        const timeout = new Promise<never>((_resolve, reject) => {
          idleTimer = setTimeout(() => {
            idleError = new ModelCallError(
              `Model SSE stream idle timeout after ${timeoutMs}ms`,
              { code: "STREAM_IDLE_TIMEOUT" },
            );
            void reader.cancel().catch(() => undefined);
            reject(idleError);
          }, timeoutMs);
        });
        readResult = Promise.race([reader.read(), timeout]);
      } else {
        readResult = reader.read();
      }
      let value: Uint8Array | undefined;
      let done: boolean;
      try {
        const chunk = await readResult;
        value = chunk.value;
        done = chunk.done;
      } finally {
        clearIdleTimer();
      }
      if (idleError !== undefined) {
        throw idleError;
      }
      if (done) {
        break;
      }
      if (value !== undefined) {
        buffer += decoder.decode(value, { stream: true });
      }
      let match = /\r?\n\r?\n/.exec(buffer);
      while (match !== null) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const parsed = parseSseBlock(block);
        if (parsed !== undefined) {
          yield parsed;
        }
        match = /\r?\n\r?\n/.exec(buffer);
      }
    }
    buffer += decoder.decode();
    const tail = parseSseBlock(buffer);
    if (tail !== undefined) {
      yield tail;
    }
  } finally {
    clearIdleTimer();
    reader.releaseLock();
  }
}
