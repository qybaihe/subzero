import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createIsolatedWorkspace } from "../src/index.js";
import { createTempDir, removeTempDir } from "./helpers.js";

describe("createIsolatedWorkspace", () => {
  const tempDirs: string[] = [];
  const track = (prefix: string): string => {
    const dir = createTempDir(prefix);
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  const initRepo = (): string => {
    const repo = track("subzero-repo-");
    const git = (...args: string[]): string =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    git("init");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    writeFileSync(join(repo, "tracked.txt"), "original\n");
    git("add", "tracked.txt");
    git("commit", "-m", "initial");
    return repo;
  };

  it("returns the shared workspace unchanged by default", () => {
    const workdir = track("subzero-shared-");
    const sessionDir = track("subzero-shared-session-");
    const workspace = createIsolatedWorkspace({ workdir, sessionDir });
    expect(workspace.mode).toBe("shared");
    expect(workspace.workdir).toBe(workdir);
    expect(workspace.rootWorkdir).toBe(workdir);
    const summary = workspace.finalize();
    expect(summary).toEqual({ mode: "shared", workdir, changedFiles: [] });
    expect(workspace.finalize()).toEqual(summary);
  });

  it("throws a descriptive error when workdir is not inside a git repository", () => {
    const workdir = track("subzero-nogit-");
    const sessionDir = track("subzero-nogit-session-");
    expect(() => createIsolatedWorkspace({ workdir, sessionDir, mode: "worktree" })).toThrow(/git/i);
  });

  it("isolates edits in a detached worktree, writes a binary patch including untracked files, and cleans up", () => {
    const repo = initRepo();
    const sessionDir = track("subzero-wt-session-");
    const workspace = createIsolatedWorkspace({ workdir: repo, sessionDir, mode: "worktree" });

    expect(workspace.mode).toBe("worktree");
    expect(workspace.rootWorkdir).toBe(repo);
    expect(workspace.workdir).toBe(join(sessionDir, "worktree"));
    expect(existsSync(join(workspace.workdir, "tracked.txt"))).toBe(true);

    writeFileSync(join(workspace.workdir, "tracked.txt"), "changed in worktree\n");
    mkdirSync(join(workspace.workdir, "src"));
    writeFileSync(join(workspace.workdir, "src", "new.ts"), "export const added = 1;\n");

    const summary = workspace.finalize();
    expect(summary.mode).toBe("worktree");
    expect(summary.changedFiles).toEqual(["src/new.ts", "tracked.txt"]);
    expect(summary.preservedWorktreePath).toBeUndefined();
    expect(summary.patchPath).toBe(join(sessionDir, "changes.patch"));
    expect(existsSync(workspace.workdir)).toBe(false);
    expect(readFileSync(join(repo, "tracked.txt"), "utf8")).toBe("original\n");
    expect(existsSync(join(repo, "src", "new.ts"))).toBe(false);

    const patch = readFileSync(summary.patchPath ?? "", "utf8");
    expect(patch).toContain("+changed in worktree");
    expect(patch).toContain("src/new.ts");
    expect(patch).toContain("+export const added = 1;");
    expect(workspace.finalize()).toBe(summary);
  });

  it("preserves a dirty worktree when preserveIfDirty is true and removes clean worktrees", () => {
    const repo = initRepo();
    const cleanSession = track("subzero-wt-clean-");
    const clean = createIsolatedWorkspace({ workdir: repo, sessionDir: cleanSession, mode: "worktree" });
    const cleanSummary = clean.finalize({ preserveIfDirty: true });
    expect(cleanSummary.changedFiles).toEqual([]);
    expect(cleanSummary.patchPath).toBeUndefined();
    expect(cleanSummary.preservedWorktreePath).toBeUndefined();
    expect(existsSync(clean.workdir)).toBe(false);

    const dirtySession = track("subzero-wt-dirty-");
    const dirty = createIsolatedWorkspace({ workdir: repo, sessionDir: dirtySession, mode: "worktree" });
    writeFileSync(join(dirty.workdir, "tracked.txt"), "dirty\n");
    const dirtySummary = dirty.finalize({ preserveIfDirty: true });
    expect(dirtySummary.changedFiles).toEqual(["tracked.txt"]);
    expect(dirtySummary.preservedWorktreePath).toBe(dirty.workdir);
    expect(existsSync(dirty.workdir)).toBe(true);
    expect(existsSync(dirtySummary.patchPath ?? "")).toBe(true);
    expect(dirty.finalize()).toBe(dirtySummary);
    execFileSync("git", ["worktree", "remove", "--force", dirty.workdir], { cwd: repo, stdio: "pipe" });
  });
});
