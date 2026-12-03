import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TIMEOUT_S, parseTimeoutSeconds, type TimeoutSeconds } from "@subzero/core";
import { afterEach, describe, expect, it } from "vitest";
import { createPiBashExecutor } from "../src/bash.js";

function seconds(value: number): TimeoutSeconds {
  return parseTimeoutSeconds(value, DEFAULT_TIMEOUT_S);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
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
    expect(isProcessAlive(grandchildPid)).toBe(false);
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
    expect(isProcessAlive(grandchildPid)).toBe(false);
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
});
