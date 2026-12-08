import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./transcript.js";

export type IsolationMode = "shared" | "worktree";

export interface WorkspaceSummary {
  readonly mode: IsolationMode;
  readonly workdir: string;
  readonly changedFiles: readonly string[];
  readonly patchPath?: string;
  readonly preservedWorktreePath?: string;
}

export interface IsolatedWorkspace {
  readonly mode: IsolationMode;
  readonly workdir: string;
  readonly rootWorkdir: string;
  finalize(options?: { readonly preserveIfDirty?: boolean }): WorkspaceSummary;
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function parseChangedFiles(porcelain: string): string[] {
  const files: string[] = [];
  for (const entry of porcelain.split("\0")) {
    if (entry.length > 3) {
      files.push(entry.slice(3));
    }
  }
  return files.sort();
}

function removeWorktree(rootWorkdir: string, worktreeDir: string): void {
  try {
    git(rootWorkdir, ["worktree", "remove", "--force", worktreeDir]);
  } catch (error) {
    if (existsSync(worktreeDir)) {
      throw error;
    }
  }
  git(rootWorkdir, ["worktree", "prune"]);
}

export function createIsolatedWorkspace(options: {
  readonly workdir: string;
  readonly sessionDir: string;
  readonly mode?: IsolationMode;
}): IsolatedWorkspace {
  const mode = options.mode ?? "shared";
  if (mode === "shared") {
    const summary: WorkspaceSummary = { mode, workdir: options.workdir, changedFiles: [] };
    return {
      mode,
      workdir: options.workdir,
      rootWorkdir: options.workdir,
      finalize: () => summary,
    };
  }

  const gitRoot = realpathSync(options.workdir);
  try {
    git(gitRoot, ["rev-parse", "--show-toplevel"]);
  } catch (error) {
    throw new Error(`workdir "${options.workdir}" is not inside a git repository`, { cause: error });
  }

  const worktreeDir = join(options.sessionDir, "worktree");
  git(gitRoot, ["worktree", "add", "--detach", worktreeDir, "HEAD"]);
  let cached: WorkspaceSummary | undefined;

  return {
    mode,
    workdir: worktreeDir,
    rootWorkdir: options.workdir,
    finalize({ preserveIfDirty = false } = {}): WorkspaceSummary {
      if (cached !== undefined) {
        return cached;
      }
      const changedFiles = parseChangedFiles(git(worktreeDir, ["status", "--porcelain", "-z", "-uall"]));
      let patchPath: string | undefined;
      if (changedFiles.length > 0) {
        git(worktreeDir, ["add", "-A"]);
        const patch = git(worktreeDir, ["diff", "--cached", "--binary", "HEAD"]);
        patchPath = join(options.sessionDir, "changes.patch");
        writeFileAtomic(patchPath, patch);
      }
      const preserved = preserveIfDirty && changedFiles.length > 0;
      if (!preserved) {
        removeWorktree(gitRoot, worktreeDir);
      }
      cached = {
        mode,
        workdir: worktreeDir,
        changedFiles,
        ...(patchPath === undefined ? {} : { patchPath }),
        ...(preserved ? { preservedWorktreePath: worktreeDir } : {}),
      };
      return cached;
    },
  };
}
