import { type ChildProcessByStdio, spawn } from "node:child_process";
import { constants as osConstants } from "node:os";
import type { Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { isTruthyFlag, scrubSecretEnv, type BashRequest, type BashResult, type SubzeroHost, type TimeoutSeconds } from "@subzero/core";
import { getShellConfig } from "@earendil-works/pi-coding-agent";

type ShellConfig = ReturnType<typeof getShellConfig>;

const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const EXIT_STDIO_GRACE_MS = 100;
const KILL_GRACE_MS = 250;
const GROUP_POLL_MS = 50;
const ANSI_PATTERN =
  /[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d\/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;
const CONTROL_CHARS_PATTERN = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFF9-\uFFFB]/g;

export interface PiBashExecutorOptions {
  readonly cwd: string;
  readonly maxOutputBytes?: number;
  readonly resolveShell?: () => ShellConfig;
  readonly env?: NodeJS.ProcessEnv;
  readonly allowSecrets?: boolean;
}

function signalProcess(target: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(target, signal);
    return true;
  } catch {
    return false;
  }
}

function signalProcessGroup(pid: number, signal: NodeJS.Signals): void {
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/F", "/T", "/PID", String(pid)], {
      stdio: "ignore",
      windowsHide: true,
    });
    killer.once("error", () => undefined);
    return;
  }
  if (signal === "SIGKILL" && process.platform === "darwin") {
    signalProcess(-pid, "SIGSTOP");
  }
  if (!signalProcess(-pid, signal)) {
    signalProcess(pid, signal);
  }
}

function isProcessGroupAlive(pid: number | undefined): boolean {
  if (pid === undefined || process.platform === "win32") {
    return false;
  }
  return signalProcess(-pid, 0);
}

function shellInvocation(
  config: ShellConfig,
  command: string,
): { command: string; args: string[]; stdin?: string } {
  const transport = config.commandTransport ?? "argv";
  switch (transport) {
    case "argv":
      return { command: config.shell, args: [...config.args, command] };
    case "stdin":
      return { command: config.shell, args: [...config.args], stdin: command };
    default: {
      const _exhaustive: never = transport;
      return _exhaustive;
    }
  }
}

function spawnShell(
  invocation: { command: string; args: string[]; stdin?: string },
  cwd: string,
  env: Record<string, string>,
): ChildProcessByStdio<Writable | null, Readable, Readable> {
  if (invocation.stdin === undefined) {
    return spawn(invocation.command, invocation.args, {
      cwd,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  }
  const child = spawn(invocation.command, invocation.args, {
    cwd,
    env,
    detached: process.platform !== "win32",
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdin.on("error", () => undefined);
  child.stdin.end(invocation.stdin);
  return child;
}

function sanitizeOutput(raw: string): string {
  return raw.replace(ANSI_PATTERN, "").replace(/\r/g, "").replace(CONTROL_CHARS_PATTERN, "");
}

export function createPiBashExecutor(options: PiBashExecutorOptions): SubzeroHost["execBash"] {
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const resolveShell = options.resolveShell ?? (() => getShellConfig());
  const baseEnv = options.env ?? process.env;
  const childEnv = scrubSecretEnv(baseEnv, {
    allowSecrets: options.allowSecrets ?? isTruthyFlag(baseEnv.SUBZERO_BASH_INHERIT_SECRETS),
  });

  return async ({ command, timeoutS, signal }: BashRequest): Promise<BashResult> => {
    if (signal.aborted) {
      return { type: "aborted", output: "" };
    }

    let shellConfig: ShellConfig;
    try {
      shellConfig = resolveShell();
    } catch (error) {
      return {
        type: "exited",
        output: error instanceof Error ? error.message : String(error),
        exitCode: 1,
      };
    }

    const child = spawnShell(shellInvocation(shellConfig, command), options.cwd, childEnv);
    const childPid = child.pid;

    const decoder = new StringDecoder("utf8");
    const chunks: string[] = [];
    let capturedBytes = 0;
    let truncated = false;
    let killReason: "timeout" | "abort" | undefined;
    let exited = false;
    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;
    let postExitTimer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    let groupPollTimer: NodeJS.Timeout | undefined;
    let armPostExitTimer: () => void = () => undefined;
    let disarmTriggers: () => void = () => undefined;
    let cleanupWatchers: () => void = () => undefined;
    let stdoutEnded = false;
    let stderrEnded = false;
    let finalized = false;
    let capturing = true;

    const append = (data: Buffer): void => {
      if (!capturing) {
        return;
      }
      if (!truncated) {
        const remaining = maxOutputBytes - capturedBytes;
        if (data.length <= remaining) {
          chunks.push(decoder.write(data));
          capturedBytes += data.length;
        } else {
          if (remaining > 0) {
            chunks.push(decoder.write(data.subarray(0, remaining)));
          }
          truncated = true;
        }
      }
      if (exited && isProcessGroupAlive(childPid)) {
        armPostExitTimer();
      }
    };

    const syncWatchers = (): void => {
      if (!exited) {
        return;
      }
      if (!isProcessGroupAlive(childPid)) {
        cleanupWatchers();
        return;
      }
      if (stdoutEnded && stderrEnded && killReason === undefined) {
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

    const onStdoutEnd = (): void => {
      stdoutEnded = true;
      syncWatchers();
    };
    const onStderrEnd = (): void => {
      stderrEnded = true;
      syncWatchers();
    };

    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.stdout.once("end", onStdoutEnd);
    child.stderr.once("end", onStderrEnd);

    const kill = (reason: "timeout" | "abort"): void => {
      if (killReason !== undefined) {
        return;
      }
      killReason = reason;
      if (childPid === undefined) {
        return;
      }
      if (process.platform === "win32") {
        signalProcessGroup(childPid, "SIGKILL");
        return;
      }
      signalProcessGroup(childPid, "SIGTERM");
      killTimer = setTimeout(() => {
        signalProcessGroup(childPid, "SIGKILL");
        cleanupWatchers();
      }, KILL_GRACE_MS);
    };

    const timeoutId = setTimeout(() => kill("timeout"), timeoutS * 1_000);
    const onAbort = (): void => kill("abort");
    signal.addEventListener("abort", onAbort, { once: true });

    disarmTriggers = (): void => {
      clearTimeout(timeoutId);
      signal.removeEventListener("abort", onAbort);
      if (groupPollTimer !== undefined) {
        clearInterval(groupPollTimer);
        groupPollTimer = undefined;
      }
    };

    cleanupWatchers = (): void => {
      disarmTriggers();
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
      child.stdout.removeListener("data", append);
      child.stderr.removeListener("data", append);
      child.stdout.removeListener("end", onStdoutEnd);
      child.stderr.removeListener("end", onStderrEnd);
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    };

    const code = await new Promise<number | null>((resolve) => {
      let settled = false;

      const finalize = (result: number | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        finalized = true;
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

      const arm = (): void => {
        if (postExitTimer !== undefined) {
          clearTimeout(postExitTimer);
        }
        postExitTimer = setTimeout(() => finalize(exitCode), EXIT_STDIO_GRACE_MS);
      };

      armPostExitTimer = arm;

      const maybeFinalize = (): void => {
        if (exited && stdoutEnded && stderrEnded) {
          finalize(exitCode);
        }
      };

      child.once("error", (error: Error) => {
        if (!exited) {
          chunks.push(error.message);
        }
        cleanupWatchers();
        finalize(1);
      });
      child.once("exit", (exitStatus: number | null, signalName: NodeJS.Signals | null) => {
        exited = true;
        exitCode = exitStatus;
        exitSignal = signalName;
        syncWatchers();
        maybeFinalize();
        if (!settled && isProcessGroupAlive(childPid)) {
          arm();
        }
      });
      child.once("close", (closeStatus: number | null) => {
        finalize(closeStatus ?? exitCode);
      });
    });

    if (!truncated) {
      chunks.push(decoder.end());
    }
    const suffix = truncated ? `\n…[output truncated after ${maxOutputBytes} bytes]…` : "";
    const output = `${sanitizeOutput(chunks.join(""))}${suffix}`;

    if (killReason === "timeout") {
      return { type: "timed_out", output, timeoutS };
    }
    if (killReason === "abort") {
      return { type: "aborted", output };
    }
    const resolvedCode = code ?? (exitSignal !== null ? 128 + (osConstants.signals[exitSignal] ?? 0) : 1);
    return { type: "exited", output, exitCode: resolvedCode };
  };
}

export type { TimeoutSeconds };
