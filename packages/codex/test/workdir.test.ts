import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorkdir } from "../src/config.js";
import { isUnsafeDefaultWorkdir, resolveDelegateWorkdir } from "../src/workdir.js";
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
    const stateDir = join(codexHome, "subzero");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(
      join(stateDir, "active-workdir.json"),
      JSON.stringify({ session_id: "sess-1", cwd: project, updated_at: new Date().toISOString() }),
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
    const stateDir = join(codexHome, "subzero");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(
      join(stateDir, "active-workdir.json"),
      JSON.stringify({ session_id: "sess-2", cwd: recorded, updated_at: new Date().toISOString() }),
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
    const statePath = join(stateDir, "active-workdir.json");
    mkdirSync(pluginCache, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(regularFile, "file");
    const serverCwd = parseWorkdir(pluginCache);
    const env = { CODEX_HOME: codexHome };

    const expectRejected = (): void => {
      expect(() => resolveDelegateWorkdir({ serverCwd, env })).toThrow(/SessionStart/);
      expect(() => resolveDelegateWorkdir({ serverCwd, env })).toThrow(/workdir/);
    };

    expectRejected();

    const invalidPayloads = [
      "{not json",
      JSON.stringify(null),
      JSON.stringify({ session_id: "x", updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: 123, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: "relative/dir", updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: join(root, "deleted"), updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: regularFile, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: parse(root).root, updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: homedir(), updated_at: "now" }),
      JSON.stringify({ session_id: "x", cwd: pluginCache, updated_at: "now" }),
    ];
    for (const payload of invalidPayloads) {
      writeFileSync(statePath, payload);
      expectRejected();
    }

    if (process.platform !== "win32") {
      removeTempDir(statePath);
      const realProject = join(root, "real-project");
      const realStateDir = join(root, "elsewhere");
      mkdirSync(realProject);
      mkdirSync(realStateDir);
      const realStatePath = join(realStateDir, "active-workdir.json");
      writeFileSync(
        realStatePath,
        JSON.stringify({ session_id: "x", cwd: realProject, updated_at: "now" }),
      );
      symlinkSync(realStatePath, statePath);
      expectRejected();
    }
  });
});
