import { getEventListeners } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_TIMEOUT_S, parseTimeoutSeconds, type TimeoutSeconds } from "@subzero/core";
import { afterEach, describe, expect, it } from "vitest";
import { parseCodexConfigToml, parseWorkdir } from "../src/config.js";
import { createCodexSandboxExecutor, sanitizeChildEnv } from "../src/sandbox.js";
import { findCodexBinary, makeTempDir, removeTempDir } from "./helpers.js";

function seconds(value: number): TimeoutSeconds {
  return parseTimeoutSeconds(value, DEFAULT_TIMEOUT_S);
}

const codexBin = findCodexBinary();

describe("Codex sandbox executor", () => {
  const tempDirs: string[] = [];
  const setup = (): string => {
    const dir = makeTempDir("subzero-codex-sandbox-");
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("scrubs DATABASE_URL, secrets, and every config.toml model_providers env_key unless opted in", () => {
    const fileConfig = parseCodexConfigToml(`
[model_providers.custom]
name = "Custom"
base_url = "https://llm.example.com/v1"
env_key = "CUSTOM_LLM_AUTH"

[model_providers.other]
name = "Other"
base_url = "https://other.example.com/v1"
env_key = "PROVIDER_LOGIN"
`);
    const env = {
      PATH: "/usr/bin:/bin",
      SUBZERO_MODEL: "gpt-5.1",
      DATABASE_URL: "postgres://user:pass@localhost/db",
      REDIS_URL: "redis://localhost:6379",
      CUSTOM_LLM_AUTH: "sk-custom",
      PROVIDER_LOGIN: "plain-login-secret",
      OPENAI_API_KEY: "sk-openai",
    };
    expect(sanitizeChildEnv(env, fileConfig)).toEqual({
      PATH: "/usr/bin:/bin",
      SUBZERO_MODEL: "gpt-5.1",
    });
    expect(
      sanitizeChildEnv({ ...env, SUBZERO_BASH_INHERIT_SECRETS: "1" }, fileConfig),
    ).toEqual({ ...env, SUBZERO_BASH_INHERIT_SECRETS: "1" });
  });

  it.skipIf(process.platform === "win32")(
    "settles on exit with a short grace and kills detached background grandchildren on timeout",
    async () => {
      const cwd = setup();
      const shim = join(cwd, "fake-codex.sh");
      writeFileSync(
        shim,
        '#!/bin/bash\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n',
      );
      chmodSync(shim, 0o755);
      const marker = join(cwd, "late-marker");
      const execBash = createCodexSandboxExecutor({
        workdir: parseWorkdir(cwd),
        codexBin: shim,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
      });

      const startedAt = performance.now();
      const result = await execBash({
        command: `echo started; (sleep 8; echo pwned > "${marker}") & wait`,
        timeoutS: seconds(1),
        signal: new AbortController().signal,
      });
      const elapsed = performance.now() - startedAt;

      expect(result.type).toBe("timed_out");
      expect(elapsed).toBeLessThan(5_000);
      if (result.type === "timed_out") {
        expect(result.output).toContain("started");
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(existsSync(marker)).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "does not pass custom provider env_key values into sandboxed bash",
    async () => {
      const cwd = setup();
      const codexHome = join(cwd, "codex-home");
      const outFile = join(cwd, "env.txt");
      const shim = join(cwd, "fake-codex.sh");
      writeFileSync(shim, '#!/bin/bash\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n');
      chmodSync(shim, 0o755);
      mkdirSync(codexHome, { recursive: true });
      writeFileSync(
        join(codexHome, "config.toml"),
        '[model_providers.custom]\nname = "Custom"\nenv_key = "PROVIDER_LOGIN"\n',
      );

      const execBash = createCodexSandboxExecutor({
        workdir: parseWorkdir(cwd),
        codexBin: shim,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          CODEX_HOME: codexHome,
          PROVIDER_LOGIN: "super-secret",
          DATABASE_URL: "postgres://secret",
        },
      });
      const result = await execBash({
        command: `echo "LOGIN=\${PROVIDER_LOGIN:-unset} DB=\${DATABASE_URL:-unset}" > "${outFile}"`,
        timeoutS: seconds(5),
        signal: new AbortController().signal,
      });
      expect(result.type).toBe("exited");
      expect(readFileSync(outFile, "utf8").trim()).toBe("LOGIN=unset DB=unset");
    },
  );

  it.skipIf(process.platform === "win32" || codexBin === undefined)(
    "keeps detached nohup jobs alive past timeoutS and removes abort listeners after stdio EOF",
    async () => {
      const cwd = setup();
      const marker = join(cwd, "done");
      const controller = new AbortController();
      const execBash = createCodexSandboxExecutor({
        workdir: parseWorkdir(cwd),
        codexBin: codexBin ?? "codex",
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: cwd, TMPDIR: process.env.TMPDIR ?? "/tmp" },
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
