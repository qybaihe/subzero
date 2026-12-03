import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join, parse } from "node:path";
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
});
