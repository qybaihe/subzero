import { spawn } from "node:child_process";
import { isTruthyFlag, scrubSecretEnv } from "@subzero/core";
import type { BashRequest, BashResult } from "@subzero/core";

export const DEFAULT_MAX_BASH_OUTPUT_CHARS = 200_000;
export const KILL_GRACE_MS = 500;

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
  let overflowed = false;

  return {
    append(chunk: string): void {
      total += chunk.length;
      if (max === 0) {
        return;
      }
      if (!overflowed) {
        if (head.length + chunk.length <= max) {
          head += chunk;
          return;
        }
        overflowed = true;
        const fromChunk = chunk.slice(0, Math.max(0, headLimit - head.length));
        head = (head + fromChunk).slice(0, headLimit);
        tail = chunk.slice(fromChunk.length);
      } else {
        tail += chunk;
      }
      if (tail.length > tailLimit) {
        tail = tail.slice(tail.length - tailLimit);
      }
    },
    render(): string {
      if (!overflowed && total <= max) {
        return head;
      }
      const dropped = Math.max(0, total - head.length - tail.length);
      return `${head}\n…[${dropped} chars dropped: bash output capped at ${max} chars]…\n${tail}`;
    },
  };
}

function hasErrnoCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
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
        env: scrubSecretEnv(process.env, {
          allowSecrets: isTruthyFlag(process.env.SUBZERO_BASH_INHERIT_SECRETS),
        }),
      });

      let stopReason: "timeout" | "abort" | undefined;
      let childExited = false;
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;

      const killGroup = (signal: NodeJS.Signals): void => {
        const pid = child.pid;
        if (pid === undefined) {
          return;
        }
        if (process.platform === "win32") {
          child.kill(signal);
          return;
        }
        try {
          process.kill(-pid, signal);
        } catch (error) {
          if (hasErrnoCode(error, "ESRCH")) {
            child.kill(signal);
            return;
          }
          throw error;
        }
      };

      const detachPipes = (): void => {
        child.stdout.removeAllListeners("data");
        child.stderr.removeAllListeners("data");
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
      };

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

      const settleStopped = (): void => {
        if (settled || stopReason === undefined) {
          return;
        }
        killGroup("SIGKILL");
        detachPipes();
        const captured = output.render();
        if (stopReason === "timeout") {
          settle({ type: "timed_out", output: captured, timeoutS: request.timeoutS });
        } else {
          settle({ type: "aborted", output: captured });
        }
      };

      const terminate = (reason: "timeout" | "abort"): void => {
        if (stopReason !== undefined || settled) {
          return;
        }
        stopReason = reason;
        killGroup("SIGTERM");
        if (childExited) {
          settleStopped();
          return;
        }
        killTimer = setTimeout(settleStopped, KILL_GRACE_MS);
        killTimer.unref();
      };

      const timeoutHandle = setTimeout(() => terminate("timeout"), request.timeoutS * 1_000);
      const onAbort = (): void => terminate("abort");
      request.signal.addEventListener("abort", onAbort, { once: true });

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => output.append(chunk));
      child.stderr.on("data", (chunk: string) => output.append(chunk));

      child.on("error", (error) => {
        detachPipes();
        output.append(`bash: spawn failed (${error.message})`);
        settle({ type: "exited", output: output.render(), exitCode: 1 });
      });

      child.on("exit", () => {
        childExited = true;
        if (stopReason !== undefined) {
          settleStopped();
        }
      });

      child.on("close", (code) => {
        if (stopReason !== undefined) {
          settleStopped();
        } else {
          settle({ type: "exited", output: output.render(), exitCode: code ?? 1 });
        }
      });
    });
}
