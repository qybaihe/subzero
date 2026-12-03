import { spawn } from "node:child_process";
import type { BashRequest, BashResult } from "@subzero/core";

export const DEFAULT_MAX_BASH_OUTPUT_CHARS = 200_000;
export const KILL_GRACE_MS = 1_500;

interface CappedBuffer {
  append(chunk: string): void;
  render(): string;
}

function createCappedBuffer(limit: number): CappedBuffer {
  const max = Math.max(0, Math.floor(limit));
  const headLimit = Math.ceil(max / 2);
  const tailLimit = Math.floor(max / 2);
  let head = "";
  let tail = "";
  let total = 0;

  return {
    append(chunk: string): void {
      if (max === 0) {
        total += chunk.length;
        return;
      }
      total += chunk.length;
      if (tail.length === 0 && head.length + chunk.length <= max) {
        head += chunk;
        return;
      }
      if (head.length < headLimit) {
        const needed = headLimit - head.length;
        head += chunk.slice(0, needed);
        tail = chunk.slice(needed) + tail;
      } else {
        tail += chunk;
      }
      if (tail.length > tailLimit) {
        tail = tail.slice(tail.length - tailLimit);
      }
    },
    render(): string {
      if (total <= max) {
        return head;
      }
      const dropped = total - head.length - tail.length;
      return `${head}\n…[${dropped} chars dropped: bash output capped at ${max} chars]…\n${tail}`;
    },
  };
}

export function createExecBash(options: {
  readonly workdir: string;
  readonly maxOutputChars?: number;
}): (request: BashRequest) => Promise<BashResult> {
  const maxOutputChars = options.maxOutputChars ?? DEFAULT_MAX_BASH_OUTPUT_CHARS;

  return (request) =>
    new Promise<BashResult>((resolve) => {
      if (request.signal.aborted) {
        resolve({ type: "aborted", output: "" });
        return;
      }

      const output = createCappedBuffer(maxOutputChars);
      const child = spawn("bash", ["-lc", request.command], {
        cwd: options.workdir,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      });

      let stopReason: "timeout" | "abort" | undefined;
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;

      const killGroup = (signal: NodeJS.Signals): void => {
        if (child.pid === undefined) {
          return;
        }
        if (process.platform === "win32") {
          child.kill(signal);
          return;
        }
        try {
          process.kill(-child.pid, signal);
        } catch {
          try {
            child.kill(signal);
          } catch {
            return;
          }
        }
      };

      const terminate = (reason: "timeout" | "abort"): void => {
        if (stopReason !== undefined || settled) {
          return;
        }
        stopReason = reason;
        killGroup("SIGTERM");
        killTimer = setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS);
        killTimer.unref();
      };

      const timeoutHandle = setTimeout(() => terminate("timeout"), request.timeoutS * 1_000);
      const onAbort = (): void => terminate("abort");
      request.signal.addEventListener("abort", onAbort, { once: true });

      const settle = (result: BashResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeoutHandle);
        if (killTimer !== undefined) {
          clearTimeout(killTimer);
        }
        request.signal.removeEventListener("abort", onAbort);
        resolve(result);
      };

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => output.append(chunk));
      child.stderr.on("data", (chunk: string) => output.append(chunk));

      child.on("error", (error) => {
        output.append(`bash: spawn failed (${error.message})`);
        settle({ type: "exited", output: output.render(), exitCode: 1 });
      });

      child.on("close", (code) => {
        const captured = output.render();
        if (stopReason === "timeout") {
          settle({ type: "timed_out", output: captured, timeoutS: request.timeoutS });
        } else if (stopReason === "abort") {
          settle({ type: "aborted", output: captured });
        } else {
          settle({ type: "exited", output: captured, exitCode: code ?? 1 });
        }
      });
    });
}
