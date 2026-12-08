import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TIMEOUT_S, parseTimeoutSeconds } from "@subzero/core";
import { fauxAssistantMessage, fauxToolCall, type TranscriptContext } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { formatChildHandoffBody, type ChildRunRecord } from "../src/index.js";
import { createHarness, type TestHarness } from "./helpers.js";

function initGitRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "subzero-pi-repo-"));
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
  };
  git("init");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  writeFileSync(join(repo, "shared.txt"), "base\n");
  git("add", "shared.txt");
  git("commit", "-m", "initial");
  return repo;
}

describe("Subzero Pi scheduling upgrades", () => {
  let harness: TestHarness | undefined;
  const scratchDirs: string[] = [];
  const preservedWorktrees: { repo: string; path: string }[] = [];
  const savedPolicyEnv = process.env.SUBZERO_POLICY;

  const track = (dir: string): string => {
    scratchDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    if (savedPolicyEnv === undefined) {
      delete process.env.SUBZERO_POLICY;
    } else {
      process.env.SUBZERO_POLICY = savedPolicyEnv;
    }
    for (const { repo, path } of preservedWorktrees.splice(0)) {
      if (existsSync(path)) {
        execFileSync("git", ["worktree", "remove", "--force", path], { cwd: repo, stdio: "pipe" });
      }
    }
    harness?.dispose();
    harness = undefined;
    for (const dir of scratchDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces per-task maxDurationS and reports max_duration in details and text", async () => {
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "sleep 5", timeout_s: 10, description: "Long sleep" }, { id: "s1" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Slept full duration."),
    ]);
    const startedAt = performance.now();
    const result = await harness.callTool({ description: "Capped", prompt: "Sleep", maxDurationS: 1 });
    expect(performance.now() - startedAt).toBeLessThan(3_500);
    expect(result.details.isError).toBe(true);
    expect(result.details.children[0]?.state).toBe("max_duration");
    expect(result.text).toContain("Status: max_duration");
    expect(result.text).toContain("max_duration_s=1 reached");
  }, 10_000);

  it("enforces extension-level maxDurationS option and inherits top-level maxDurationS in parallel mode", async () => {
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "sleep 5", timeout_s: 10, description: "Sleep A" }, { id: "pa" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "sleep 5", timeout_s: 10, description: "Sleep B" }, { id: "pb" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Slept A."),
      fauxAssistantMessage("Slept B."),
    ]);
    const result = await harness.callTool({
      maxDurationS: 1,
      tasks: [
        { description: "Slow A", prompt: "Sleep A" },
        { description: "Slow B", prompt: "Sleep B" },
      ],
    });
    expect(result.details.children.map((child) => child.state)).toEqual(["max_duration", "max_duration"]);
    harness.dispose();

    harness = await createHarness({ maxDurationS: parseTimeoutSeconds(1, DEFAULT_TIMEOUT_S) });
    harness.faux.setResponses([
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "sleep 5", timeout_s: 10, description: "Sleep option" }, { id: "so" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("Slept option."),
    ]);
    const optionRun = await harness.callTool({ description: "Option cap", prompt: "Sleep" });
    expect(optionRun.details.children[0]?.state).toBe("max_duration");
  }, 15_000);

  it("isolates parallel workers editing the same file in git worktrees and returns applicable patches", async () => {
    const repo = track(initGitRepo());
    harness = await createHarness();
    const respond = (context: TranscriptContext) => {
      const firstUser = context.messages.find((message) => message.role === "user");
      const prompt = firstUser?.role === "user" && typeof firstUser.content === "string" ? firstUser.content : "";
      const label = prompt.includes("Write A") ? "worker-a" : "worker-b";
      if (context.messages.some((message) => message.role === "toolResult")) {
        return fauxAssistantMessage(`${label} done.`);
      }
      return fauxAssistantMessage(
        [
          fauxToolCall(
            "bash",
            { command: `printf '${label}\\n' > shared.txt`, description: `Write ${label}` },
            { id: `call-${label}` },
          ),
        ],
        { stopReason: "toolUse" },
      );
    };
    harness.faux.setResponses(Array.from({ length: 4 }, () => respond));

    const result = await harness.callTool({
      cwd: repo,
      isolation: "worktree",
      tasks: [
        { name: "worker-a", description: "Edit as A", prompt: "Write A" },
        { name: "worker-b", description: "Edit as B", prompt: "Write B" },
      ],
    });

    expect(result.details.isError).toBe(false);
    expect(readFileSync(join(repo, "shared.txt"), "utf8")).toBe("base\n");
    const [childA, childB] = result.details.children;
    expect(childA?.changedFiles).toEqual(["shared.txt"]);
    expect(childB?.changedFiles).toEqual(["shared.txt"]);
    expect(childA?.patchPath).toBeDefined();
    expect(childB?.patchPath).toBeDefined();
    expect(childA?.preservedWorktreePath).toBeDefined();
    expect(childB?.preservedWorktreePath).toBeDefined();
    if (childA?.preservedWorktreePath && childB?.preservedWorktreePath) {
      preservedWorktrees.push({ repo, path: childA.preservedWorktreePath }, { repo, path: childB.preservedWorktreePath });
      expect(readFileSync(join(childA.preservedWorktreePath, "shared.txt"), "utf8")).toBe("worker-a\n");
      expect(readFileSync(join(childB.preservedWorktreePath, "shared.txt"), "utf8")).toBe("worker-b\n");
    }
    for (const child of [childA, childB]) {
      expect(child?.handoff).toContain(`Worktree: ${child?.preservedWorktreePath}`);
      expect(child?.handoff).toContain(`Patch: ${child?.patchPath}`);
      expect(child?.handoff).toContain("Changed files: shared.txt");
      execFileSync("git", ["apply", "--check", child?.patchPath ?? ""], { cwd: repo, stdio: "pipe" });
    }
    expect(result.text).toContain("Patch: ");
    expect(result.text).toContain("Changed files: shared.txt");
  }, 20_000);

  it("supports single-task worktree isolation and removes clean worktrees", async () => {
    const repo = track(initGitRepo());
    harness = await createHarness();
    harness.faux.setResponses([
      fauxAssistantMessage("Clean check done."),
    ]);
    const result = await harness.callTool({
      description: "Clean check",
      prompt: "Check status",
      cwd: repo,
      isolation: "worktree",
    });
    expect(result.details.isError).toBe(false);
    expect(result.details.children[0]?.patchPath).toBeUndefined();
    expect(result.details.children[0]?.preservedWorktreePath).toBeUndefined();
    expect(result.details.children[0]?.changedFiles).toEqual([]);
    const worktrees = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: repo, encoding: "utf8" });
    expect(worktrees.match(/^worktree /gm)).toHaveLength(1);
  }, 15_000);

  it("reports an error instead of throwing when worktree isolation is requested outside a git repo", async () => {
    harness = await createHarness();
    const result = await harness.callTool({
      description: "No git",
      prompt: "Try worktree",
      isolation: "worktree",
    });
    expect(result.details.isError).toBe(true);
    expect(result.details.children[0]?.state).toBe("error");
    expect(result.text).toMatch(/not inside a git repository/);
    expect(harness.faux.state.callCount).toBe(0);
  });

  it("honors SUBZERO_POLICY, explicit policy overrides, and explains auto policy bypasses", async () => {
    process.env.SUBZERO_POLICY = "never";
    harness = await createHarness();
    const neverResult = await harness.callTool({ description: "Blocked", prompt: "Do not call" });
    expect(harness.faux.state.callCount).toBe(0);
    expect(neverResult.details.children[0]?.state).toBe("bypassed_policy");
    harness.dispose();

    harness = await createHarness({ policy: { mode: "always" } });
    harness.faux.setResponses([fauxAssistantMessage("Allowed.")]);
    const allowedResult = await harness.callTool({ description: "Allowed", prompt: "Run anyway" });
    expect(allowedResult.details.children[0]?.state).toBe("completed");
    expect(allowedResult.text).toContain("Allowed.");
    harness.dispose();

    delete process.env.SUBZERO_POLICY;
    harness = await createHarness();
    harness.registry.registerProvider("cheap", {
      baseUrl: "https://cheap.example.test",
      apiKey: "sk-cheap",
      api: "openai-completions",
      models: [
        {
          id: "gpt-5-mini",
          name: "Mini",
          reasoning: false,
          input: ["text"],
          cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 },
          contextWindow: 128_000,
          maxTokens: 8_192,
        },
      ],
      streamSimple: () => {
        throw new Error("lower-tier model should be bypassed by auto policy");
      },
    });
    const bypassed = await harness.callTool({
      description: "Cheap task",
      prompt: "Try mini",
      model: "cheap/gpt-5-mini",
    });
    expect(bypassed.details.children[0]?.state).toBe("bypassed_policy");
    expect(bypassed.text).toContain(
      'Model bypassed by Subzero auto policy; pass a frontier model or configure policy: { mode: "always" }',
    );
  });

  it("prunes stale session directories older than 7 days at executeSubagent start", async () => {
    harness = await createHarness();
    const staleDir = join(harness.sessionsRoot, "stale-session");
    const freshDir = join(harness.sessionsRoot, "fresh-session");
    mkdirSync(staleDir, { recursive: true });
    mkdirSync(freshDir, { recursive: true });
    const staleTranscript = join(staleDir, "transcript.json");
    const freshTranscript = join(freshDir, "transcript.json");
    writeFileSync(staleTranscript, '{"items":[]}');
    writeFileSync(freshTranscript, '{"items":[]}');
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1_000);
    utimesSync(staleTranscript, eightDaysAgo, eightDaysAgo);
    utimesSync(staleDir, eightDaysAgo, eightDaysAgo);

    harness.faux.setResponses([fauxAssistantMessage("Fresh run.")]);
    const result = await harness.callTool({ description: "Prune", prompt: "Run" });
    expect(result.details.isError).toBe(false);
    expect(existsSync(staleDir)).toBe(false);
    expect(existsSync(freshDir)).toBe(true);
    expect(readdirSync(harness.sessionsRoot)).not.toContain("stale-session");
  });

  it("includes worktree metadata in formatChildHandoffBody when patch or worktree is preserved", () => {
    const record: ChildRunRecord = {
      childId: "wt-1",
      name: "worker",
      description: "Worktree task",
      cwd: "/repo",
      model: "faux/faux-frontier",
      status: "completed",
      summary: "Done.",
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        turns: 1,
        toolCalls: 0,
        contextEdits: 0,
        elapsedMs: 10,
      },
      transcriptPath: "/sessions/wt-1/transcript.json",
      patchPath: "/sessions/wt-1/changes.patch",
      preservedWorktreePath: "/sessions/wt-1/worktree",
      changedFiles: ["a.ts", "b.ts"],
    };
    expect(formatChildHandoffBody(record)).toBe(
      [
        "Done.",
        "Worktree: /sessions/wt-1/worktree",
        "Patch: /sessions/wt-1/changes.patch",
        "Changed files: a.ts, b.ts",
      ].join("\n"),
    );
  });
});
