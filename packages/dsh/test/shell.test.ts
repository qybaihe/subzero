import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_TIMEOUT_S, parseTimeoutSeconds } from "@subzero/core";
import { parseSessionId } from "../src/ids.js";
import { createBashExecutor, shellRunResultToBashResult } from "../src/shell.js";
import { createTestHarness, makeShellRunResult, runRealBash } from "./helpers.js";
import type { TestHarness } from "./helpers.js";

describe("createBashExecutor", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  it("forwards cwd, timeoutMs, signal, parent sandbox policy, and DSH_* env through ctx.shell", async () => {
    harness = await createTestHarness({
      shellHandler: (spec) =>
        makeShellRunResult({
          timeoutMs: spec.timeoutMs,
          stdout: { text: "ok\n", truncated: false },
          stderr: { text: "warn\n", truncated: false },
          sandbox: { mode: "workspace-write", denied: true },
        }),
    });
    const childId = parseSessionId("child-session-1");
    const execBash = createBashExecutor(harness.ctx, harness.parent, childId, harness.workspaceDir);
    const controller = new AbortController();
    const timeoutS = parseTimeoutSeconds(45, DEFAULT_TIMEOUT_S);
    const result = await execBash({ command: "echo ok", timeoutS, signal: controller.signal });

    expect(result).toEqual({
      type: "exited",
      exitCode: 0,
      output: "ok\n[stderr]\nwarn\n[sandbox: file access denied under workspace-write mode]",
    });

    const resolved = harness.shell.resolveCalls[0];
    expect(resolved?.command).toBe("echo ok");
    expect(resolved?.workdir).toBe(harness.workspaceDir);
    expect(resolved?.timeoutMs).toBe(45_000);
    expect(resolved?.onExpiry).toBe("kill");
    expect(resolved?.signal).toBe(controller.signal);
    expect(resolved?.sandboxPolicy).toEqual({
      mode: "workspace-write",
      workspaceRoot: harness.workspaceDir,
      sessionId: harness.parent.session.id,
    });
    expect(resolved?.dshEnv?.DSH_SHELL).toBe("1");
    expect(resolved?.dshEnv?.DSH_SESSION_ID).toBe(childId);
    expect(typeof resolved?.dshEnv?.DSH_HOME).toBe("string");
    expect(harness.shell.executeCalls[0]?.timeoutMs).toBe(45_000);
  });

  it("maps timed_out, aborted, and truncated spill output", () => {
    const timeoutS = parseTimeoutSeconds(10, DEFAULT_TIMEOUT_S);
    const signal = new AbortController().signal;
    expect(
      shellRunResultToBashResult(
        makeShellRunResult({
          timedOut: true,
          exitCode: null,
          stdout: { text: "partial", truncated: true, spillPath: "/tmp/spill.txt" },
        }),
        timeoutS,
        signal,
      ),
    ).toEqual({
      type: "timed_out",
      timeoutS: 10,
      output: "partial\n[output truncated; full output: /tmp/spill.txt]",
    });

    expect(
      shellRunResultToBashResult(
        makeShellRunResult({ aborted: true, exitCode: null, stdout: { text: "stopped", truncated: false } }),
        timeoutS,
        signal,
      ),
    ).toEqual({ type: "aborted", output: "stopped" });
  });

  it("does not spawn when the caller signal is already aborted", async () => {
    harness = await createTestHarness();
    const execBash = createBashExecutor(harness.ctx, harness.parent, parseSessionId("c1"), harness.workspaceDir);
    const controller = new AbortController();
    controller.abort();
    const result = await execBash({
      command: "echo should-not-run",
      timeoutS: parseTimeoutSeconds(5, DEFAULT_TIMEOUT_S),
      signal: controller.signal,
    });
    expect(result).toEqual({ type: "aborted", output: "" });
    expect(harness.shell.executeCalls).toHaveLength(0);
  });

  it("kills real bash processes on timeout and caller abort", async () => {
    harness = await createTestHarness({ shellHandler: runRealBash });
    const execBash = createBashExecutor(harness.ctx, harness.parent, parseSessionId("c-real"), harness.workspaceDir);

    const normal = await execBash({
      command: "printf 'hello\\n'; printf 'oops\\n' >&2; exit 3",
      timeoutS: parseTimeoutSeconds(10, DEFAULT_TIMEOUT_S),
      signal: new AbortController().signal,
    });
    expect(normal).toEqual({ type: "exited", exitCode: 3, output: "hello\n[stderr]\noops\n" });

    const timedOut = await execBash({
      command: "sleep 5",
      timeoutS: parseTimeoutSeconds(1, DEFAULT_TIMEOUT_S),
      signal: new AbortController().signal,
    });
    expect(timedOut.type).toBe("timed_out");

    const controller = new AbortController();
    const pending = execBash({
      command: "sleep 5",
      timeoutS: parseTimeoutSeconds(30, DEFAULT_TIMEOUT_S),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 50);
    const aborted = await pending;
    expect(aborted.type).toBe("aborted");
  }, 15_000);
});
