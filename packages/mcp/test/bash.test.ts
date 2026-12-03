import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isTimeoutSeconds } from "@subzero/core";
import type { TimeoutSeconds } from "@subzero/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createExecBash } from "../src/index.js";

describe("createExecBash", () => {
  const dirs: string[] = [];

  const setup = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "subzero-bash-test-"));
    dirs.push(dir);
    return dir;
  };

  const seconds = (value: number): TimeoutSeconds => {
    if (!isTimeoutSeconds(value)) {
      throw new Error("invalid test timeout");
    }
    return value;
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs bash -lc in workdir and captures combined stdout/stderr and exit code", async () => {
    const dir = setup();
    const exec = createExecBash({ workdir: dir });
    const result = await exec({
      command: 'printf "out" && printf "err" >&2 && exit 7',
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

  it("kills the whole process group on timeout", async () => {
    const dir = setup();
    const marker = join(dir, "survived.txt");
    const exec = createExecBash({ workdir: dir });
    const startedAt = Date.now();
    const result = await exec({
      command: `(sleep 2 && touch "${marker}") & sleep 5 & wait`,
      timeoutS: seconds(1),
      signal: new AbortController().signal,
    });
    expect(result.type).toBe("timed_out");
    expect(Date.now() - startedAt).toBeLessThan(4_000);
    await new Promise((resolve) => setTimeout(resolve, 2_200));
    expect(() => readFileSync(marker, "utf8")).toThrow();
  }, 10_000);

  it("kills the whole process group on abort", async () => {
    const dir = setup();
    const marker = join(dir, "aborted-survived.txt");
    const exec = createExecBash({ workdir: dir });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const result = await exec({
      command: `(sleep 1 && touch "${marker}") & sleep 5 & wait`,
      timeoutS: seconds(30),
      signal: controller.signal,
    });
    expect(result.type).toBe("aborted");
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(() => readFileSync(marker, "utf8")).toThrow();
  }, 10_000);

  it("settles promptly on timeout when a detached grandchild holds stdio and drops its late output", async () => {
    const dir = setup();
    const marker = join(dir, "grandchild-ran.txt");
    const exec = createExecBash({ workdir: dir });
    const script = [
      "import os, sys, time",
      "pid = os.fork()",
      "if pid == 0:",
      "    os.setsid()",
      "    time.sleep(1.5)",
      "    try:",
      '        print("late-output", flush=True)',
      "    except BrokenPipeError:",
      "        pass",
      `    open(${JSON.stringify(marker)}, "w").write("ran")`,
      "    os._exit(0)",
      'print("parent-ready", flush=True)',
      "time.sleep(3.5)",
    ].join("\n");

    const startedAt = Date.now();
    const result = await exec({
      command: `python3 -c '${script}'`,
      timeoutS: seconds(1),
      signal: new AbortController().signal,
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.type).toBe("timed_out");
    expect(elapsedMs).toBeLessThan(2_500);
    expect(result.output).toContain("parent-ready");
    expect(result.output).not.toContain("late-output");

    await vi.waitFor(() => expect(existsSync(marker)).toBe(true), { timeout: 2_500, interval: 50 });
    expect(result.output).not.toContain("late-output");
  }, 10_000);

  it("settles promptly on abort when a detached grandchild holds stdio open", async () => {
    const dir = setup();
    const exec = createExecBash({ workdir: dir });
    const controller = new AbortController();
    const script = [
      "import os, time",
      "pid = os.fork()",
      "if pid == 0:",
      "    os.setsid()",
      "    time.sleep(2)",
      "    os._exit(0)",
      "time.sleep(5)",
    ].join("\n");
    setTimeout(() => controller.abort(), 150);

    const startedAt = Date.now();
    const result = await exec({
      command: `python3 -c '${script}'`,
      timeoutS: seconds(30),
      signal: controller.signal,
    });

    expect(result.type).toBe("aborted");
    expect(Date.now() - startedAt).toBeLessThan(1_500);
  }, 10_000);

  it("kills background jobs that outlive the shell when aborted", async () => {
    const dir = setup();
    const marker = join(dir, "outlived-shell.txt");
    const exec = createExecBash({ workdir: dir });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);

    const startedAt = Date.now();
    const result = await exec({
      command: `(sleep 1 && touch "${marker}") & exit 0`,
      timeoutS: seconds(30),
      signal: controller.signal,
    });

    expect(result.type).toBe("aborted");
    expect(Date.now() - startedAt).toBeLessThan(1_500);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect(existsSync(marker)).toBe(false);
  }, 10_000);

  it("scrubs secret environment variables by default and only inherits them on explicit opt-in", async () => {
    const dir = setup();
    const exec = createExecBash({ workdir: dir });
    vi.stubEnv("SUBZERO_API_KEY", "sk-subzero-secret-123");
    vi.stubEnv("OTHER_API_KEY", "sk-other");
    vi.stubEnv("CUSTOM_AUTH_TOKEN", "tok-secret");
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost/db");
    vi.stubEnv("SUBZERO_BASH_INHERIT_SECRETS", "0");

    const probe =
      'printf "%s|%s|%s|%s" "${SUBZERO_API_KEY:-unset}" "${OTHER_API_KEY:-unset}" "${CUSTOM_AUTH_TOKEN:-unset}" "${DATABASE_URL:-unset}"';
    const scrubbed = await exec({
      command: probe,
      timeoutS: seconds(10),
      signal: new AbortController().signal,
    });
    expect(scrubbed).toEqual({ type: "exited", exitCode: 0, output: "unset|unset|unset|unset" });

    for (const flag of ["1", "true"]) {
      vi.stubEnv("SUBZERO_BASH_INHERIT_SECRETS", flag);
      const inherited = await exec({
        command: probe,
        timeoutS: seconds(10),
        signal: new AbortController().signal,
      });
      expect(inherited).toEqual({
        type: "exited",
        exitCode: 0,
        output: "sk-subzero-secret-123|sk-other|tok-secret|postgres://user:pass@localhost/db",
      });
    }
  });

  it("enforces maxOutputChars across separate chunks with a single truncation notice", async () => {
    const dir = setup();
    const exec = createExecBash({ workdir: dir, maxOutputChars: 100 });
    const result = await exec({
      command: 'printf "%080d" 1; sleep 0.1; printf "%080d" 2',
      timeoutS: seconds(10),
      signal: new AbortController().signal,
    });
    expect(result.type).toBe("exited");
    const notices = result.output.match(/bash output capped at 100 chars/g) ?? [];
    expect(notices).toHaveLength(1);
    expect(result.output.length).toBeLessThanOrEqual(175);
    const parts = result.output.split("\n…[60 chars dropped: bash output capped at 100 chars]…\n");
    expect(parts).toEqual(["0".repeat(50), `${"0".repeat(49)}2`]);
  });

  it("caps runaway output while keeping head and tail", async () => {
    const dir = setup();
    const exec = createExecBash({ workdir: dir, maxOutputChars: 1_000 });
    const result = await exec({
      command: "printf 'START'; head -c 50000 /dev/zero | tr '\\0' 'x'; printf 'END'",
      timeoutS: seconds(10),
      signal: new AbortController().signal,
    });
    expect(result.type).toBe("exited");
    expect(result.output.length).toBeLessThan(1_200);
    expect(result.output.startsWith("START")).toBe(true);
    expect(result.output.endsWith("END")).toBe(true);
    expect(result.output).toContain("bash output capped at 1000 chars");
  });

  it.skipIf(process.platform === "win32")(
    "does not crash the host when a session-changing child makes group kill return EPERM",
    async () => {
      const dir = setup();
      const exec = createExecBash({ workdir: dir });
      const script = [
        "import os, time",
        "z = os.fork()",
        "if z == 0:",
        "    os._exit(0)",
        "time.sleep(0.2)",
        "os.setsid()",
        'print("ready", flush=True)',
        "time.sleep(30)",
      ].join("\n");
      const result = await exec({
        command: `python3 -c '${script}' & wait`,
        timeoutS: seconds(1),
        signal: new AbortController().signal,
      });
      expect(result.type).toBe("timed_out");
      expect(result.output).toContain("ready");
    },
  );
});
