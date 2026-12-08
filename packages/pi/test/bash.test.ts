import { getEventListeners } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TIMEOUT_S, parseTimeoutSeconds, type TimeoutSeconds } from "@subzero/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPiBashExecutor } from "../src/bash.js";

function seconds(value: number): TimeoutSeconds {
  return parseTimeoutSeconds(value, DEFAULT_TIMEOUT_S);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const state = stat.slice(stat.lastIndexOf(")") + 2).charAt(0);
      if (state === "Z" || state === "X") {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

describe("createPiBashExecutor", () => {
  const dirs: string[] = [];
  const setup = (): string => {
    const cwd = mkdtempSync(join(tmpdir(), "subzero-pi-bash-"));
    dirs.push(cwd);
    return cwd;
  };

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs commands in the given cwd and returns combined stdout/stderr with exit code", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({ cwd });
    const result = await execBash({
      command: 'printf "out"; printf "err" >&2; exit 7',
      timeoutS: seconds(10),
      signal: new AbortController().signal,
    });
    expect(result.type).toBe("exited");
    if (result.type === "exited") {
      expect(result.exitCode).toBe(7);
      expect(result.output).toContain("out");
      expect(result.output).toContain("err");
    }
  });

  it("scrubs API keys and database URLs from child bash environment by default", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({
      cwd,
      env: {
        PATH: process.env.PATH ?? "",
        OPENAI_API_KEY: "sk-openai-secret",
        ANTHROPIC_API_KEY: "sk-anthropic-secret",
        DATABASE_URL: "postgres://user:pass@localhost/db",
        SESSION_TOKEN: "tok-secret",
        SAFE_VALUE: "visible",
      },
    });
    const result = await execBash({
      command: 'printf "%s|%s|%s|%s|%s" "${OPENAI_API_KEY:-unset}" "${ANTHROPIC_API_KEY:-unset}" "${DATABASE_URL:-unset}" "${SESSION_TOKEN:-unset}" "${SAFE_VALUE:-unset}"',
      timeoutS: seconds(5),
      signal: new AbortController().signal,
    });
    expect(result).toEqual({ type: "exited", output: "unset|unset|unset|unset|visible", exitCode: 0 });
  });

  it("preserves secrets when SUBZERO_BASH_INHERIT_SECRETS=1 or allowSecrets is true", async () => {
    const cwd = setup();
    const env = {
      PATH: process.env.PATH ?? "",
      OPENAI_API_KEY: "sk-openai-secret",
      DATABASE_URL: "postgres://user:pass@localhost/db",
      SUBZERO_BASH_INHERIT_SECRETS: "1",
    };
    const viaFlag = createPiBashExecutor({ cwd, env });
    const flagResult = await viaFlag({
      command: 'printf "%s|%s" "$OPENAI_API_KEY" "$DATABASE_URL"',
      timeoutS: seconds(5),
      signal: new AbortController().signal,
    });
    expect(flagResult).toEqual({
      type: "exited",
      output: "sk-openai-secret|postgres://user:pass@localhost/db",
      exitCode: 0,
    });

    const viaOption = createPiBashExecutor({
      cwd,
      allowSecrets: true,
      env: { PATH: process.env.PATH ?? "", OPENAI_API_KEY: "sk-option" },
    });
    const optionResult = await viaOption({
      command: 'printf "%s" "$OPENAI_API_KEY"',
      timeoutS: seconds(5),
      signal: new AbortController().signal,
    });
    expect(optionResult).toEqual({ type: "exited", output: "sk-option", exitCode: 0 });

    const explicitDeny = createPiBashExecutor({ cwd, allowSecrets: false, env });
    const deniedResult = await explicitDeny({
      command: 'printf "%s" "${OPENAI_API_KEY:-unset}"',
      timeoutS: seconds(5),
      signal: new AbortController().signal,
    });
    expect(deniedResult).toEqual({ type: "exited", output: "unset", exitCode: 0 });
  });

  it("kills the whole process group on timeout and reports timed_out", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({ cwd });
    const startedAt = performance.now();
    const result = await execBash({
      command: "sleep 30 & echo $! > child.pid; wait",
      timeoutS: seconds(1),
      signal: new AbortController().signal,
    });
    const elapsed = performance.now() - startedAt;

    expect(result.type).toBe("timed_out");
    if (result.type === "timed_out") {
      expect(result.timeoutS).toBe(1);
    }
    expect(elapsed).toBeLessThan(5_000);
    const grandchildPid = Number(readFileSync(join(cwd, "child.pid"), "utf8").trim());
    expect(Number.isInteger(grandchildPid)).toBe(true);
    await vi.waitFor(() => expect(isProcessAlive(grandchildPid)).toBe(false), { timeout: 2_000, interval: 50 });
  });

  it("kills the process group on abort and reports aborted", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({ cwd });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50);
    const startedAt = performance.now();
    const result = await execBash({
      command: "sleep 30 & echo $! > child.pid; wait",
      timeoutS: seconds(60),
      signal: controller.signal,
    });
    clearTimeout(timer);

    expect(result.type).toBe("aborted");
    expect(performance.now() - startedAt).toBeLessThan(5_000);
    const grandchildPid = Number(readFileSync(join(cwd, "child.pid"), "utf8").trim());
    await vi.waitFor(() => expect(isProcessAlive(grandchildPid)).toBe(false), { timeout: 2_000, interval: 50 });
  });

  it("returns aborted immediately when the signal is already aborted", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({ cwd });
    const marker = join(cwd, "should-not-exist");
    const controller = new AbortController();
    controller.abort();
    const result = await execBash({
      command: `touch ${marker}`,
      timeoutS: seconds(5),
      signal: controller.signal,
    });
    expect(result.type).toBe("aborted");
    expect(existsSync(marker)).toBe(false);
  });

  it("does not hang on detached background processes that inherit stdio", async () => {
    const cwd = setup();
    const execBash = createPiBashExecutor({ cwd });
    const startedAt = performance.now();
    const result = await execBash({
      command: "sleep 2 & echo finished",
      timeoutS: seconds(10),
      signal: new AbortController().signal,
    });
    expect(result.type).toBe("exited");
    if (result.type === "exited") {
      expect(result.exitCode).toBe(0);
      expect(result.output).toContain("finished");
    }
    expect(performance.now() - startedAt).toBeLessThan(1_500);
  });

  it.skipIf(process.platform === "win32")(
    "kills background subshells on abort even after the shell leader has already exited",
    async () => {
      const cwd = setup();
      const marker = join(cwd, "pwned");
      const controller = new AbortController();
      const execBash = createPiBashExecutor({
        cwd,
        resolveShell: () => ({ shell: "/bin/bash", args: ["-c"] }),
      });

      const result = await execBash({
        command: `(sleep 1.5; echo pwned > "${marker}") &`,
        timeoutS: seconds(1),
        signal: controller.signal,
      });
      expect(result.type).toBe("exited");

      await new Promise((resolve) => setTimeout(resolve, 150));
      controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 1_700));

      expect(existsSync(marker)).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "kills background subshells when timeout_s elapses after the shell leader exited",
    async () => {
      const cwd = setup();
      const marker = join(cwd, "pwned-timeout");
      const execBash = createPiBashExecutor({
        cwd,
        resolveShell: () => ({ shell: "/bin/bash", args: ["-c"] }),
      });

      const result = await execBash({
        command: `(sleep 1.5; echo pwned > "${marker}") &`,
        timeoutS: seconds(1),
        signal: new AbortController().signal,
      });
      expect(result.type).toBe("exited");

      await new Promise((resolve) => setTimeout(resolve, 1_800));
      expect(existsSync(marker)).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "allows background jobs with redirected stdio to complete after the shell exits",
    async () => {
      const cwd = setup();
      const marker = join(cwd, "daemon-done");
      const execBash = createPiBashExecutor({
        cwd,
        resolveShell: () => ({ shell: "/bin/bash", args: ["-c"] }),
      });

      const result = await execBash({
        command: `nohup bash -c 'sleep 0.3; echo done > "${marker}"' > /dev/null 2>&1 &`,
        timeoutS: seconds(1),
        signal: new AbortController().signal,
      });
      expect(result.type).toBe("exited");

      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(readFileSync(marker, "utf8").trim()).toBe("done");
    },
  );

  it.skipIf(process.platform === "win32")(
    "keeps nohup jobs alive and removes abort listeners when a short-lived job holds stdio past exit grace",
    async () => {
      const cwd = setup();
      const marker = join(cwd, "done");
      const controller = new AbortController();
      const execBash = createPiBashExecutor({
        cwd,
        resolveShell: () => ({ shell: "/bin/bash", args: ["-c"] }),
      });

      const result = await execBash({
        command: `nohup bash -c 'sleep 1.3; echo ok > "${marker}"' > /dev/null 2>&1 & (sleep 0.3) &`,
        timeoutS: seconds(1),
        signal: controller.signal,
      });
      expect(result).toEqual({ type: "exited", output: "", exitCode: 0 });
      await new Promise((resolve) => setTimeout(resolve, 1_600));
      expect(existsSync(marker)).toBe(true);
      expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    },
  );
});
