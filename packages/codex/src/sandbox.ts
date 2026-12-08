import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { constants as osConstants, tmpdir } from "node:os";
import { join } from "node:path";
import { isTruthyFlag, scrubSecretEnv, type BashRequest, type BashResult, type TimeoutSeconds } from "@subzero/core";
import { loadCodexFileConfig, type CodexFileConfig, type Workdir } from "./config.js";

const MAX_CAPTURE_BYTES = 2 * 1024 * 1024;
const EXIT_STDIO_GRACE_MS = 100;
const KILL_GRACE_MS = 250;
const GROUP_POLL_MS = 50;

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

export function sanitizeChildEnv(
  env: NodeJS.ProcessEnv,
  fileConfig: CodexFileConfig = loadCodexFileConfig(env),
): Record<string, string> {
  const extraDeniedNames = [...fileConfig.providers.values()]
    .map((provider) => provider.envKey)
    .filter((name): name is string => name !== undefined);
  return scrubSecretEnv(env, {
    allowSecrets: isTruthyFlag(env.SUBZERO_BASH_INHERIT_SECRETS),
    extraDeniedNames,
  });
}

function signalProcess(target: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(target, signal);
    return true;
  } catch {
    return false;
  }
}

function signalProcessGroup(pid: number | undefined, signal: NodeJS.Signals, fallback: () => void): void {
  if (pid === undefined || process.platform === "win32") {
    fallback();
    return;
  }
  if (signal === "SIGKILL" && process.platform === "darwin") {
    signalProcess(-pid, "SIGSTOP");
  }
  if (!signalProcess(-pid, signal)) {
    fallback();
  }
}

function isProcessGroupAlive(pid: number | undefined): boolean {
  if (pid === undefined || process.platform === "win32") {
    return false;
  }
  return signalProcess(-pid, 0);
}

function resolveSandboxCodexHome(): string {
  const dir = join(tmpdir(), "subzero-codex", "sandbox-home");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function createCodexSandboxExecutor(options: {
  readonly workdir: Workdir;
  readonly codexBin?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fileConfig?: CodexFileConfig;
}): (request: BashRequest) => Promise<BashResult> {
  const env = options.env ?? process.env;
  const codexBin = options.codexBin ?? resolveCodexBinary(env);
  const childEnv = sanitizeChildEnv(env, options.fileConfig ?? loadCodexFileConfig(env));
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
      env: { ...env, CODEX_HOME: resolveSandboxCodexHome() },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const childPid = child.pid;

    let output = "";
    let outputBytes = 0;
    let truncated = false;
    let stopReason: "timeout" | "abort" | undefined;
    let settled = false;
    let exited = false;
    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;
    let stdoutEnded = false;
    let stderrEnded = false;
    let postExitTimer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    let groupPollTimer: NodeJS.Timeout | undefined;
    let capturing = true;

    const append = (chunk: Buffer): void => {
      if (!capturing) {
        return;
      }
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

    const disarmTriggers = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (groupPollTimer !== undefined) {
        clearInterval(groupPollTimer);
        groupPollTimer = undefined;
      }
    };

    const cleanupWatchers = (): void => {
      disarmTriggers();
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
      capturing = false;
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    };

    const syncWatchers = (): void => {
      if (!exited) {
        return;
      }
      if (!isProcessGroupAlive(childPid)) {
        cleanupWatchers();
        return;
      }
      if (stdoutEnded && stderrEnded && stopReason === undefined) {
        disarmTriggers();
        return;
      }
      if (groupPollTimer === undefined && process.platform !== "win32") {
        groupPollTimer = setInterval(() => {
          if (!isProcessGroupAlive(childPid)) {
            cleanupWatchers();
          }
        }, GROUP_POLL_MS);
      }
    };

    const finish = (result: BashResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (postExitTimer !== undefined) {
        clearTimeout(postExitTimer);
      }
      if (groupPollTimer === undefined) {
        cleanupWatchers();
      } else {
        capturing = false;
        child.stdout.resume();
        child.stderr.resume();
        child.unref();
      }
      resolve(result);
    };

    const settleFromExit = (): void => {
      const captured = truncated ? `${output}\n[output truncated at ${MAX_CAPTURE_BYTES} bytes]` : output;
      if (stopReason === "abort" || (signal.aborted && stopReason === undefined)) {
        finish({ type: "aborted", output: captured });
      } else if (stopReason === "timeout") {
        finish({ type: "timed_out", output: captured, timeoutS });
      } else {
        const code =
          exitCode ?? (exitSignal !== null ? 128 + (osConstants.signals[exitSignal] ?? 0) : 1);
        finish({ type: "exited", output: captured, exitCode: code });
      }
    };

    const terminate = (reason: "timeout" | "abort"): void => {
      if (stopReason !== undefined) {
        return;
      }
      stopReason = reason;
      const fallback = (): void => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGKILL");
        }
      };
      if (childPid === undefined || process.platform === "win32") {
        fallback();
        return;
      }
      signalProcessGroup(childPid, "SIGTERM", fallback);
      killTimer = setTimeout(() => {
        signalProcessGroup(childPid, "SIGKILL", fallback);
        cleanupWatchers();
      }, KILL_GRACE_MS);
    };

    const onAbort = (): void => {
      terminate("abort");
    };

    const timer = setTimeout(() => {
      terminate("timeout");
    }, timeoutS * 1_000);

    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.stdout.once("end", () => {
      stdoutEnded = true;
      syncWatchers();
      if (exited && stderrEnded) {
        settleFromExit();
      }
    });
    child.stderr.once("end", () => {
      stderrEnded = true;
      syncWatchers();
      if (exited && stdoutEnded) {
        settleFromExit();
      }
    });

    child.on("error", (error) => {
      cleanupWatchers();
      finish({
        type: "exited",
        output: `${output}\ncodex sandbox failed to start (${codexBin}): ${error.message}`.trim(),
        exitCode: 127,
      });
    });

    child.on("exit", (code, signalName) => {
      exited = true;
      exitCode = code;
      exitSignal = signalName;
      syncWatchers();
      if (stdoutEnded && stderrEnded) {
        settleFromExit();
        return;
      }
      if (isProcessGroupAlive(childPid)) {
        postExitTimer = setTimeout(settleFromExit, EXIT_STDIO_GRACE_MS);
      }
    });

    child.on("close", () => {
      settleFromExit();
    });
  });
}
