import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isTimeoutSeconds } from "@subzero/core";
import type { TimeoutSeconds } from "@subzero/core";
import { afterEach, describe, expect, it } from "vitest";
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
});
