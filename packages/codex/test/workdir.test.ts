import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorkdir } from "../src/config.js";
import {
  collectAncestorPids,
  isUnsafeDefaultWorkdir,
  resolveDelegateWorkdir,
  resolveSessionWorkdir,
} from "../src/workdir.js";
import { makeTempDir, removeTempDir } from "./helpers.js";

describe("Codex delegate workdir resolution", () => {
  const tempDirs: string[] = [];
  const setup = (): string => {
    const dir = realpathSync(makeTempDir("subzero-codex-wd-"));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("detects Codex plugin cache directories and filesystem roots as unsafe defaults", () => {
    const root = setup();
    const pluginCache = join(root, "codex-home", "plugins", "cache", "subzero-local", "subzero", "0.1.0");
    mkdirSync(pluginCache, { recursive: true });
    const project = join(root, "project");
    mkdirSync(project);

    expect(isUnsafeDefaultWorkdir(parseWorkdir(pluginCache))).toBe(true);
    expect(
      isUnsafeDefaultWorkdir(parseWorkdir(project), { CODEX_HOME: join(root, "codex-home") }),
    ).toBe(false);
    expect(isUnsafeDefaultWorkdir("/Users/test/.codex/plugins/cache/openai-curated/subzero/1.0.0")).toBe(true);
    expect(isUnsafeDefaultWorkdir(parseWorkdir(parse(root).root))).toBe(true);
  });

  it("rejects omitted workdir when running from a plugin cache unless SUBZERO_WORKDIR is set", () => {
    const root = setup();
    const pluginCache = join(root, "codex-home", "plugins", "cache", "mkt", "subzero", "local");
    const project = join(root, "project");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(project);
    const serverCwd = parseWorkdir(pluginCache);

    expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: serverCwd, env: {} })).toThrow(
      /workdir/i,
    );
    expect(
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: project,
        env: { SUBZERO_WORKDIR: project },
      }),
    ).toBe(realpathSync(project));
    expect(resolveDelegateWorkdir({ serverCwd, requestedWorkdir: project, env: {} })).toBe(
      realpathSync(project),
    );
  });

  it("rejects workdir paths that escape the session workspace root, including '..' and symlinks", () => {
    const root = setup();
    const project = join(root, "project");
    const sub = join(project, "packages", "core");
    const sibling = join(root, "project-other");
    mkdirSync(sub, { recursive: true });
    mkdirSync(sibling);
    const serverCwd = parseWorkdir(project);

    expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: root, env: {} })).toThrow(
      /outside the allowed workspace/,
    );
    expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: "..", env: {} })).toThrow(
      /absolute path/,
    );
    expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: sibling, env: {} })).toThrow(
      /outside the allowed workspace/,
    );
    expect(resolveDelegateWorkdir({ serverCwd, requestedWorkdir: sub, env: {} })).toBe(realpathSync(sub));

    if (process.platform !== "win32") {
      const escapeLink = join(project, "escape");
      symlinkSync(root, escapeLink);
      expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: escapeLink, env: {} })).toThrow(
        /outside the allowed workspace/,
      );
    }
  });

  it("honors SUBZERO_CODEX_ALLOWED_ROOTS and explicit SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1", () => {
    const root = setup();
    const project = join(root, "project");
    const shared = join(root, "shared");
    const outside = join(root, "outside");
    mkdirSync(project);
    mkdirSync(shared);
    mkdirSync(outside);
    const serverCwd = parseWorkdir(project);

    expect(
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: shared,
        env: { SUBZERO_CODEX_ALLOWED_ROOTS: `${project}:${shared}` },
      }),
    ).toBe(realpathSync(shared));
    expect(
      () => resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: outside,
        env: { SUBZERO_CODEX_ALLOWED_ROOTS: `${project}:${shared}` },
      }),
    ).toThrow(/outside the allowed workspace/);
    expect(
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: outside,
        env: { SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR: "1" },
      }),
    ).toBe(realpathSync(outside));
  });

  it("accepts explicit project paths containing plugins/cache when they are outside CODEX_HOME", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const serverCwd = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const wpProject = join(root, "wordpress-site", "wp-content", "plugins", "cache", "src");
    mkdirSync(serverCwd, { recursive: true });
    mkdirSync(wpProject, { recursive: true });

    expect(
      resolveDelegateWorkdir({
        serverCwd: parseWorkdir(serverCwd),
        requestedWorkdir: wpProject,
        env: { CODEX_HOME: codexHome },
      }),
    ).toBe(realpathSync(wpProject));
  });

  it.skipIf(process.platform === "win32")(
    "detects Codex plugin cache when CODEX_HOME/plugins is a symlink",
    () => {
      const root = setup();
      const codexHome = join(root, "codex-home");
      const externalStore = join(root, "external-store");
      mkdirSync(join(externalStore, "cache", "mkt", "subzero", "0.1.0"), { recursive: true });
      mkdirSync(codexHome, { recursive: true });
      symlinkSync(externalStore, join(codexHome, "plugins"));
      const serverCwd = parseWorkdir(join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0"));

      expect(isUnsafeDefaultWorkdir(serverCwd, { CODEX_HOME: codexHome })).toBe(true);
      expect(() => resolveDelegateWorkdir({ serverCwd, env: { CODEX_HOME: codexHome } })).toThrow(/workdir/i);

      const codexHome2 = join(root, "codex-home-2");
      const externalCache = join(root, "external-cache");
      mkdirSync(join(externalCache, "mkt", "subzero", "0.1.0"), { recursive: true });
      mkdirSync(join(codexHome2, "plugins"), { recursive: true });
      symlinkSync(externalCache, join(codexHome2, "plugins", "cache"));
      const serverCwd2 = parseWorkdir(join(codexHome2, "plugins", "cache", "mkt", "subzero", "0.1.0"));
      expect(isUnsafeDefaultWorkdir(serverCwd2, { CODEX_HOME: codexHome2 })).toBe(true);
      expect(() => resolveDelegateWorkdir({ serverCwd: serverCwd2, env: { CODEX_HOME: codexHome2 } })).toThrow(/workdir/i);
      const cacheRoot2 = parseWorkdir(join(codexHome2, "plugins", "cache"));
      expect(isUnsafeDefaultWorkdir(cacheRoot2, { CODEX_HOME: codexHome2 })).toBe(true);
      expect(() =>
        resolveDelegateWorkdir({
          serverCwd: serverCwd2,
          requestedWorkdir: cacheRoot2,
          env: { CODEX_HOME: codexHome2 },
        }),
      ).toThrow(/Refusing to run/);
    },
  );

  it("rejects HOME and its parent directory when launched from the Codex plugin cache", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    mkdirSync(pluginCache, { recursive: true });
    const parentOfHome = dirname(homedir());
    const serverCwd = parseWorkdir(pluginCache);

    expect(() =>
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: homedir(), env: { CODEX_HOME: codexHome } }),
    ).toThrow(/Refusing to run/);
    if (parentOfHome !== parse(homedir()).root) {
      expect(() =>
        resolveDelegateWorkdir({ serverCwd, requestedWorkdir: parentOfHome, env: { CODEX_HOME: codexHome } }),
      ).toThrow(/Refusing to run/);
    }
  });

  it("falls back to the SessionStart-recorded workdir when launched from a plugin cache", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const project = join(root, "project");
    const subdir = join(project, "packages", "core");
    const sibling = join(root, "sibling");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(subdir, { recursive: true });
    mkdirSync(sibling);
    const sessionsDir = join(codexHome, "subzero", "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      join(sessionsDir, "sess-1.json"),
      JSON.stringify({
        session_id: "sess-1",
        cwd: project,
        codex_pid: process.ppid,
        updated_at: new Date().toISOString(),
      }),
    );
    const serverCwd = parseWorkdir(pluginCache);
    const env = { CODEX_HOME: codexHome };

    expect(resolveDelegateWorkdir({ serverCwd, env })).toBe(realpathSync(project));
    expect(resolveDelegateWorkdir({ serverCwd, requestedWorkdir: serverCwd, env })).toBe(
      realpathSync(project),
    );
    expect(resolveDelegateWorkdir({ serverCwd, requestedWorkdir: subdir, env })).toBe(realpathSync(subdir));
    expect(() => resolveDelegateWorkdir({ serverCwd, requestedWorkdir: sibling, env })).toThrow(
      /outside the allowed workspace/,
    );
    expect(
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: sibling,
        env: { ...env, SUBZERO_CODEX_ALLOWED_ROOTS: sibling },
      }),
    ).toBe(realpathSync(sibling));
    expect(
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: sibling,
        env: { ...env, SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR: "1" },
      }),
    ).toBe(realpathSync(sibling));
  });

  it("prefers SUBZERO_WORKDIR over the recorded session workdir and ignores it when serverCwd is safe", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const recorded = join(root, "recorded");
    const pinned = join(root, "pinned");
    const direct = join(root, "direct");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(recorded);
    mkdirSync(pinned);
    mkdirSync(direct);
    const sessionsDir = join(codexHome, "subzero", "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      join(sessionsDir, "sess-2.json"),
      JSON.stringify({
        session_id: "sess-2",
        cwd: recorded,
        codex_pid: process.ppid,
        updated_at: new Date().toISOString(),
      }),
    );

    expect(
      resolveDelegateWorkdir({
        serverCwd: parseWorkdir(pluginCache),
        env: { CODEX_HOME: codexHome, SUBZERO_WORKDIR: pinned },
      }),
    ).toBe(realpathSync(pinned));
    expect(
      resolveDelegateWorkdir({ serverCwd: parseWorkdir(direct), env: { CODEX_HOME: codexHome } }),
    ).toBe(realpathSync(direct));
  });

  it("rejects stale, malformed, symlinked, or unsafe recorded session workdirs with hook trust guidance", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const regularFile = join(root, "not-a-dir.txt");
    const stateDir = join(codexHome, "subzero");
    const sessionsDir = join(stateDir, "sessions");
    const statePath = join(sessionsDir, "x.json");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(regularFile, "file");
    const serverCwd = parseWorkdir(pluginCache);
    const env = { CODEX_HOME: codexHome };
    const codexPid = process.ppid;

    const expectRejected = (): void => {
      expect(() => resolveDelegateWorkdir({ serverCwd, env })).toThrow(/SessionStart/);
      expect(() => resolveDelegateWorkdir({ serverCwd, env })).toThrow(/workdir/);
    };

    expectRejected();

    const invalidPayloads = [
      "{not json",
      JSON.stringify(null),
      JSON.stringify({ session_id: "x", cwd: root, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: root, codex_pid: "nope", updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: root, codex_pid: -5, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: root, codex_pid: 999_999_999, updated_at: "now" }),
      JSON.stringify({ session_id: "x", codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: 123, codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: "relative/dir", codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: join(root, "deleted"), codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: regularFile, codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: parse(root).root, codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: homedir(), codex_pid: codexPid, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: pluginCache, codex_pid: codexPid, updated_at: "now" }),
    ];
    for (const payload of invalidPayloads) {
      writeFileSync(statePath, payload);
      expectRejected();
    }
    writeFileSync(statePath, "x".repeat(20_000));
    expectRejected();

    if (process.platform !== "win32") {
      removeTempDir(statePath);
      const realProject = join(root, "real-project");
      const realStateDir = join(root, "elsewhere");
      mkdirSync(realProject);
      mkdirSync(realStateDir);
      const realStatePath = join(realStateDir, "x.json");
      writeFileSync(
        realStatePath,
        JSON.stringify({ session_id: "x", cwd: realProject, codex_pid: codexPid, updated_at: "now" }),
      );
      symlinkSync(realStatePath, statePath);
      expectRejected();

      removeTempDir(statePath);
      removeTempDir(sessionsDir);
      mkdirSync(sessionsDir);
      const elsewhereSessions = join(root, "elsewhere-sessions");
      mkdirSync(elsewhereSessions);
      writeFileSync(
        join(elsewhereSessions, "x.json"),
        JSON.stringify({ session_id: "x", cwd: realProject, codex_pid: codexPid, updated_at: "now" }),
      );
      removeTempDir(sessionsDir);
      symlinkSync(elsewhereSessions, sessionsDir);
      expectRejected();
    }
  });

  it("isolates concurrent sessions A and B under the same CODEX_HOME for implicit and explicit workdir", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const repoA = join(root, "repo-a");
    const subdirA = join(repoA, "src");
    const repoB = join(root, "repo-b");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(subdirA, { recursive: true });
    mkdirSync(repoB);
    const stateDir = join(codexHome, "subzero");
    const sessionsDir = join(stateDir, "sessions");
    mkdirSync(sessionsDir, { recursive: true });

    writeFileSync(
      join(sessionsDir, "session-A.json"),
      JSON.stringify({
        session_id: "session-A",
        cwd: repoA,
        codex_pid: 4101,
        updated_at: "2026-01-01T00:00:00.000Z",
      }),
    );
    writeFileSync(
      join(sessionsDir, "session-B.json"),
      JSON.stringify({
        session_id: "session-B",
        cwd: repoB,
        codex_pid: 4202,
        updated_at: "2026-01-02T00:00:00.000Z",
      }),
    );
    writeFileSync(
      join(stateDir, "active-workdir.json"),
      JSON.stringify({ session_id: "session-B", cwd: repoB, updated_at: "2026-01-03T00:00:00.000Z" }),
    );

    const serverCwd = parseWorkdir(pluginCache);
    const env = { CODEX_HOME: codexHome };

    expect(resolveDelegateWorkdir({ serverCwd, env, ancestorPids: [4101] })).toBe(realpathSync(repoA));
    expect(
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: repoA, env, ancestorPids: [4101] }),
    ).toBe(realpathSync(repoA));
    expect(
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: subdirA, env, ancestorPids: [4101] }),
    ).toBe(realpathSync(subdirA));
    expect(() =>
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: repoB, env, ancestorPids: [4101] }),
    ).toThrow(/outside the allowed workspace/);

    expect(resolveDelegateWorkdir({ serverCwd, env, ancestorPids: [4202] })).toBe(realpathSync(repoB));
    expect(
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: repoB, env, ancestorPids: [4202] }),
    ).toBe(realpathSync(repoB));
    expect(() =>
      resolveDelegateWorkdir({ serverCwd, requestedWorkdir: repoA, env, ancestorPids: [4202] }),
    ).toThrow(/outside the allowed workspace/);
  });

  it("matches Codex ancestors beyond the direct parent and picks the freshest record per codex_pid", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const repoOld = join(root, "repo-old");
    const repoNew = join(root, "repo-new");
    const repoOther = join(root, "repo-other");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(repoOld);
    mkdirSync(repoNew);
    mkdirSync(repoOther);
    const sessionsDir = join(codexHome, "subzero", "sessions");
    mkdirSync(sessionsDir, { recursive: true });

    writeFileSync(
      join(sessionsDir, "older.json"),
      JSON.stringify({
        session_id: "older",
        cwd: repoOld,
        codex_pid: 5001,
        updated_at: "2026-01-01T00:00:00.000Z",
      }),
    );
    writeFileSync(
      join(sessionsDir, "fresher.json"),
      JSON.stringify({
        session_id: "fresher",
        cwd: repoNew,
        codex_pid: 5001,
        updated_at: "2026-01-02T00:00:00.000Z",
      }),
    );
    writeFileSync(
      join(sessionsDir, "unrelated.json"),
      JSON.stringify({
        session_id: "unrelated",
        cwd: repoOther,
        codex_pid: 5002,
        updated_at: "2026-01-03T00:00:00.000Z",
      }),
    );

    const env = { CODEX_HOME: codexHome };
    expect(resolveSessionWorkdir({ env, ancestorPids: [4999, 5000, 5001] })).toBe(realpathSync(repoNew));
    expect(
      resolveDelegateWorkdir({ serverCwd: parseWorkdir(pluginCache), env, ancestorPids: [4999, 5000, 5001] }),
    ).toBe(realpathSync(repoNew));
  });

  it("prefers the nearest ancestor Codex session over a newer grandparent session", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "1.0.0");
    const repoParent = join(root, "repo-parent");
    const repoChild = join(root, "repo-child");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(repoParent);
    mkdirSync(repoChild);
    const sessionsDir = join(codexHome, "subzero", "sessions");
    mkdirSync(sessionsDir, { recursive: true });

    writeFileSync(
      join(sessionsDir, "parent.json"),
      JSON.stringify({
        session_id: "parent",
        cwd: repoParent,
        codex_pid: 6100,
        updated_at: "2026-01-01T00:00:10.000Z",
      }),
    );
    writeFileSync(
      join(sessionsDir, "child.json"),
      JSON.stringify({
        session_id: "child",
        cwd: repoChild,
        codex_pid: 6200,
        updated_at: "2026-01-01T00:00:05.000Z",
      }),
    );

    const env = { CODEX_HOME: codexHome };
    expect(resolveSessionWorkdir({ env, ancestorPids: [6200, 6100, 1] })).toBe(realpathSync(repoChild));
    expect(
      resolveDelegateWorkdir({
        serverCwd: parseWorkdir(pluginCache),
        requestedWorkdir: repoChild,
        env,
        ancestorPids: [6200, 6100, 1],
      }),
    ).toBe(realpathSync(repoChild));
  });

  it("never routes to another session when no record matches this MCP server process tree", () => {
    const root = setup();
    const codexHome = join(root, "codex-home");
    const pluginCache = join(codexHome, "plugins", "cache", "mkt", "subzero", "0.1.0");
    const repoB = join(root, "repo-b");
    const pinned = join(root, "pinned");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(repoB);
    mkdirSync(pinned);
    const stateDir = join(codexHome, "subzero");
    const sessionsDir = join(stateDir, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      join(sessionsDir, "session-B.json"),
      JSON.stringify({
        session_id: "session-B",
        cwd: repoB,
        codex_pid: 4202,
        updated_at: new Date().toISOString(),
      }),
    );
    writeFileSync(
      join(stateDir, "active-workdir.json"),
      JSON.stringify({ session_id: "session-B", cwd: repoB, updated_at: new Date().toISOString() }),
    );

    const serverCwd = parseWorkdir(pluginCache);
    const env = { CODEX_HOME: codexHome };
    expect(() => resolveDelegateWorkdir({ serverCwd, env, ancestorPids: [4101] })).toThrow(
      /Cannot determine project workdir/,
    );
    expect(() => resolveDelegateWorkdir({ serverCwd, env, ancestorPids: [] })).toThrow(/workdir/);
    expect(
      resolveDelegateWorkdir({
        serverCwd,
        env: { ...env, SUBZERO_WORKDIR: pinned },
        ancestorPids: [4101],
      }),
    ).toBe(realpathSync(pinned));
    expect(() =>
      resolveDelegateWorkdir({
        serverCwd,
        requestedWorkdir: repoB,
        env: { ...env, SUBZERO_WORKDIR: pinned },
        ancestorPids: [4101],
      }),
    ).toThrow(/outside the allowed workspace/);
  });

  it.skipIf(process.platform === "win32")(
    "collects real POSIX ancestor PIDs starting at process.ppid",
    () => {
      const expected: number[] = [];
      let current = process.ppid;
      for (let depth = 0; depth < 16 && current > 1; depth += 1) {
        expected.push(current);
        const raw = execFileSync("ps", ["-o", "ppid=", "-p", String(current)], {
          encoding: "utf8",
        }).trim();
        const next = Number(raw);
        if (!Number.isInteger(next) || next <= 1) {
          break;
        }
        current = next;
      }

      const ancestors = collectAncestorPids();
      expect(ancestors[0]).toBe(process.ppid);
      for (const pid of expected) {
        expect(ancestors).toContain(pid);
      }
      expect(collectAncestorPids({ ppid: 4321, platform: "win32" })).toEqual([4321]);
    },
  );
});
