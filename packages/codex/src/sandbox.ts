import { spawn } from "node:child_process";
import type { BashRequest, BashResult, TimeoutSeconds } from "@subzero/core";
import type { Workdir } from "./config.js";

const MAX_CAPTURE_BYTES = 2 * 1024 * 1024;
const SECRET_ENV_PATTERN = /(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)/i;

export function resolveCodexBinary(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.SUBZERO_CODEX_BIN?.trim();
  return override === undefined || override.length === 0 ? "codex" : override;
}

export function buildSandboxArgs(options: { readonly workdir: Workdir; readonly command: string }): string[] {
  return [
    "sandbox",
    "--permission-profile",
    ":workspace",
    "-C",
    options.workdir,
    "--",
    "/bin/bash",
    "-c",
    options.command,
  ];
}

function sanitizeChildEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !SECRET_ENV_PATTERN.test(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

function killProcessTree(pid: number | undefined, fallback: () => void): void {
  if (pid === undefined) {
    fallback();
    return;
  }
  if (process.platform === "win32") {
    fallback();
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    fallback();
  }
}

export function createCodexSandboxExecutor(options: {
  readonly workdir: Workdir;
  readonly codexBin?: string;
  readonly env?: NodeJS.ProcessEnv;
}): (request: BashRequest) => Promise<BashResult> {
  const codexBin = options.codexBin ?? resolveCodexBinary(options.env);
  const childEnv = sanitizeChildEnv(options.env ?? process.env);
  return (request) => runSandboxedBash({ ...request, workdir: options.workdir, codexBin, env: childEnv });
}

export function runSandboxedBash(options: {
  readonly command: string;
  readonly timeoutS: TimeoutSeconds;
  readonly signal: AbortSignal;
  readonly workdir: Workdir;
  readonly codexBin: string;
  readonly env: Record<string, string>;
}): Promise<BashResult> {
  const { command, timeoutS, signal, workdir, codexBin, env } = options;
  if (signal.aborted) {
    return Promise.resolve({ type: "aborted", output: "" });
  }

  return new Promise<BashResult>((resolve) => {
    const args = buildSandboxArgs({ workdir, command });
    const child = spawn(codexBin, args, {
      cwd: workdir,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    let outputBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const append = (chunk: Buffer): void => {
      if (outputBytes >= MAX_CAPTURE_BYTES) {
        truncated = true;
        return;
      }
      const remaining = MAX_CAPTURE_BYTES - outputBytes;
      const slice = chunk.subarray(0, remaining);
      output += slice.toString("utf8");
      outputBytes += slice.byteLength;
      if (slice.byteLength < chunk.byteLength) {
        truncated = true;
      }
    };

    const finish = (result: BashResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const terminate = (): void => {
      killProcessTree(child.pid, () => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGKILL");
        }
      });
    };

    const onAbort = (): void => {
      terminate();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutS * 1_000);

    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", append);
    child.stderr.on("data", append);

    child.on("error", (error) => {
      finish({
        type: "exited",
        output: `${output}\ncodex sandbox failed to start (${codexBin}): ${error.message}`.trim(),
        exitCode: 127,
      });
    });

    child.on("close", (code) => {
      const captured = truncated ? `${output}\n[output truncated at ${MAX_CAPTURE_BYTES} bytes]` : output;
      if (signal.aborted) {
        finish({ type: "aborted", output: captured });
      } else if (timedOut) {
        finish({ type: "timed_out", output: captured, timeoutS });
      } else {
        finish({ type: "exited", output: captured, exitCode: code ?? 1 });
      }
    });
  });
}
