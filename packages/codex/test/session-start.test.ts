import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { makeTempDir, packageRoot, removeTempDir } from "./helpers.js";

const hookPath = join(packageRoot, "hooks", "session-start.mjs");

const SessionRecordFileSchema = z.object({
  session_id: z.string().min(1),
  cwd: z.string(),
  codex_pid: z.number().int().positive(),
  updated_at: z.string(),
});

function runSessionStartHook(options: {
  readonly input: string;
  readonly env: Record<string, string | undefined>;
}): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
  };
  for (const [key, value] of Object.entries(options.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [hookPath],
      { env, timeout: 10_000 },
      (error, stdout, stderr) => {
        if (error !== null && typeof error.code === "string") {
          reject(error);
          return;
        }
        const code = typeof error?.code === "number" ? error.code : 0;
        resolve({ code, stdout, stderr });
      },
    );
    child.stdin?.end(options.input);
  });
}

describe("Codex SessionStart hook", () => {
  const tempDirs: string[] = [];
  const setup = (): string => {
    const dir = realpathSync(makeTempDir("subzero-session-start-"));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("atomically records session_id, canonical cwd, codex_pid, and updated_at with 0700/0600 permissions", async () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const project = join(root, "project");
    mkdirSync(project);

    const result = await runSessionStartHook({
      input: JSON.stringify({
        session_id: "sess-abc",
        transcript_path: join(codexHome, "sessions", "rollout.jsonl"),
        cwd: project,
        hook_event_name: "SessionStart",
        model: "gpt-5.1",
        source: "startup",
      }),
      env: { CODEX_HOME: codexHome },
    });

    expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
    const stateDir = join(codexHome, "subzero");
    const sessionsDir = join(stateDir, "sessions");
    const statePath = join(sessionsDir, "sess-abc.json");
    const record = SessionRecordFileSchema.parse(JSON.parse(readFileSync(statePath, "utf8")));
    expect(record.session_id).toBe("sess-abc");
    expect(record.cwd).toBe(realpathSync(project));
    expect(record.codex_pid).toBe(process.pid);
    expect(Number.isNaN(Date.parse(record.updated_at))).toBe(false);
    expect(existsSync(join(stateDir, "active-workdir.json"))).toBe(false);
    expect(readdirSync(stateDir)).toEqual(["sessions"]);
    expect(readdirSync(sessionsDir)).toEqual(["sess-abc.json"]);
    if (process.platform !== "win32") {
      expect(statSync(stateDir).mode & 0o777).toBe(0o700);
      expect(statSync(sessionsDir).mode & 0o777).toBe(0o700);
      expect(statSync(statePath).mode & 0o777).toBe(0o600);
    }
  });

  it.skipIf(process.platform === "win32")(
    "replaces existing session state atomically and tightens loose directory and file permissions",
    async () => {
      const root = setup();
      const codexHome = join(root, "codex-home");
      const project = join(root, "project");
      const stateDir = join(codexHome, "subzero");
      const sessionsDir = join(stateDir, "sessions");
      const statePath = join(sessionsDir, "sess-new.json");
      mkdirSync(project);
      mkdirSync(sessionsDir, { recursive: true, mode: 0o755 });
      chmodSync(stateDir, 0o755);
      chmodSync(sessionsDir, 0o755);
      writeFileSync(
        statePath,
        '{"session_id":"sess-new","cwd":"/old","codex_pid":1,"updated_at":"old"}',
        { mode: 0o644 },
      );
      chmodSync(statePath, 0o644);

      const result = await runSessionStartHook({
        input: JSON.stringify({ session_id: "sess-new", cwd: project }),
        env: { CODEX_HOME: codexHome },
      });

      expect(result.code).toBe(0);
      const record = SessionRecordFileSchema.parse(JSON.parse(readFileSync(statePath, "utf8")));
      expect(record.session_id).toBe("sess-new");
      expect(record.cwd).toBe(realpathSync(project));
      expect(record.codex_pid).toBe(process.pid);
      expect(statSync(stateDir).mode & 0o777).toBe(0o700);
      expect(statSync(sessionsDir).mode & 0o777).toBe(0o700);
      expect(statSync(statePath).mode & 0o777).toBe(0o600);
      expect(readdirSync(sessionsDir)).toEqual(["sess-new.json"]);
    },
  );

  it("keeps concurrent sessions in separate per-session files without overwriting each other", async () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const repoA = join(root, "repo-a");
    const repoB = join(root, "repo-b");
    mkdirSync(repoA);
    mkdirSync(repoB);

    const [first, second] = await Promise.all([
      runSessionStartHook({
        input: JSON.stringify({ session_id: "session-A", cwd: repoA }),
        env: { CODEX_HOME: codexHome },
      }),
      runSessionStartHook({
        input: JSON.stringify({ session_id: "session-B", cwd: repoB }),
        env: { CODEX_HOME: codexHome },
      }),
    ]);

    expect(first).toEqual({ code: 0, stdout: "", stderr: "" });
    expect(second).toEqual({ code: 0, stdout: "", stderr: "" });
    const sessionsDir = join(codexHome, "subzero", "sessions");
    expect(readdirSync(sessionsDir).sort()).toEqual(["session-A.json", "session-B.json"]);
    const recordA = SessionRecordFileSchema.parse(
      JSON.parse(readFileSync(join(sessionsDir, "session-A.json"), "utf8")),
    );
    const recordB = SessionRecordFileSchema.parse(
      JSON.parse(readFileSync(join(sessionsDir, "session-B.json"), "utf8")),
    );
    expect(recordA.cwd).toBe(realpathSync(repoA));
    expect(recordB.cwd).toBe(realpathSync(repoB));
  });

  it("defaults to HOME/.codex when CODEX_HOME is not set", async () => {
    const root = setup();
    const home = join(root, "home");
    const project = join(root, "project");
    mkdirSync(home);
    mkdirSync(project);

    const result = await runSessionStartHook({
      input: JSON.stringify({ session_id: "sess-home", cwd: project }),
      env: { HOME: home, CODEX_HOME: undefined },
    });

    expect(result.code).toBe(0);
    const statePath = join(home, ".codex", "subzero", "sessions", "sess-home.json");
    expect(existsSync(statePath)).toBe(true);
    expect(SessionRecordFileSchema.parse(JSON.parse(readFileSync(statePath, "utf8"))).cwd).toBe(
      realpathSync(project),
    );
  });

  it("no-ops with exit code 0 on malformed, non-directory, or oversized input", async () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const regularFile = join(root, "file.txt");
    writeFileSync(regularFile, "not a directory");
    const sessionsDir = join(codexHome, "subzero", "sessions");

    const inputs = [
      "",
      "{not json",
      "null",
      "[]",
      JSON.stringify({ cwd: root }),
      JSON.stringify({ session_id: "", cwd: root }),
      JSON.stringify({ session_id: "   ", cwd: root }),
      JSON.stringify({ session_id: "../escape", cwd: root }),
      JSON.stringify({ session_id: "nested/evil", cwd: root }),
      JSON.stringify({ session_id: "..", cwd: root }),
      JSON.stringify({ session_id: "missing-cwd" }),
      JSON.stringify({ session_id: "bad-cwd", cwd: 42 }),
      JSON.stringify({ session_id: "blank-cwd", cwd: "   " }),
      JSON.stringify({ session_id: "rel-cwd", cwd: "relative/path" }),
      JSON.stringify({ session_id: "gone-cwd", cwd: join(root, "does-not-exist") }),
      JSON.stringify({ session_id: "file-cwd", cwd: regularFile }),
      JSON.stringify({ session_id: "x".repeat(70_000), cwd: root }),
    ];

    for (const input of inputs) {
      const result = await runSessionStartHook({ input, env: { CODEX_HOME: codexHome } });
      expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
      expect(existsSync(sessionsDir) ? readdirSync(sessionsDir) : []).toEqual([]);
    }
    expect(existsSync(join(root, "escape.json"))).toBe(false);
  });

  it("never fails session start when CODEX_HOME cannot be created", async () => {
    const root = setup();
    const blockingFile = join(root, "blocked");
    writeFileSync(blockingFile, "file blocking directory creation");

    const result = await runSessionStartHook({
      input: JSON.stringify({ session_id: "sess-blocked", cwd: root }),
      env: { CODEX_HOME: blockingFile },
    });

    expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
  });
});
