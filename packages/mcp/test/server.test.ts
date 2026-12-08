import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SESSION_TTL_MS } from "@subzero/core";
import { afterEach, describe, expect, it } from "vitest";
import { DelegateInputSchema, runDelegate, sessionRootDir } from "../src/index.js";
import type { FetchLike } from "../src/index.js";

const CHAT_COMPLETED = {
  choices: [{ message: { role: "assistant", content: "done" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
};

function makeFetch(reply: (callIndex: number) => Response): FetchLike {
  let callIndex = 0;
  return async () => {
    callIndex += 1;
    return reply(callIndex);
  };
}

describe("DelegateInputSchema", () => {
  it("accepts single and batch shapes and rejects empty tasks arrays", () => {
    expect(DelegateInputSchema.safeParse({ task: "inspect" }).success).toBe(true);
    expect(
      DelegateInputSchema.safeParse({
        tasks: [{ task: "a", isolation: "worktree" }, { task: "b", model: "gpt-6-astra" }],
        max_duration_s: 120,
        isolation: "worktree",
      }).success,
    ).toBe(true);
    expect(DelegateInputSchema.safeParse({ tasks: [] }).success).toBe(false);
    expect(DelegateInputSchema.safeParse({ max_duration_s: 0 }).success).toBe(false);
  });
});

describe("runDelegate", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      if (existsSync(join(dir, ".git"))) {
        execFileSync("git", ["worktree", "prune"], { cwd: dir, stdio: "ignore" });
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const makeTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "subzero-server-test-"));
    tempDirs.push(dir);
    return dir;
  };

  it("rejects missing or simultaneous task and tasks with the invalid-arguments message", async () => {
    const workdir = makeTempDir();
    const env = {
      SUBZERO_PROVIDER: "openai-chat",
      SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
      SUBZERO_API_KEY: "test",
    };
    await expect(
      runDelegate({}, new AbortController().signal, { env, cwd: workdir }),
    ).rejects.toThrow("Invalid arguments for tool delegate: provide either task or tasks");
    await expect(
      runDelegate({ task: "one", tasks: [{ task: "two" }] }, new AbortController().signal, { env, cwd: workdir }),
    ).rejects.toThrow("Invalid arguments for tool delegate: provide either task or tasks");
  });

  it("marks bypassed_policy as an actionable error", async () => {
    const workdir = makeTempDir();
    const outcome = await runDelegate(
      { task: "investigate", model: "deepseek-chat" },
      new AbortController().signal,
      {
        env: {
          SUBZERO_PROVIDER: "openai-chat",
          SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
          SUBZERO_API_KEY: "test",
        },
        cwd: workdir,
      },
    );
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("subzero bypassed for deepseek-chat (lower_tier_model)");
    expect(outcome.text).toContain("use the host's native subagent tool for lower-tier models or set SUBZERO_POLICY=always");
  });

  it("validates resolveWorkdir before creating a worktree and returns changed files, patch, and preserved worktree", async () => {
    const repo = makeTempDir();
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@subzero.local"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Subzero Test"], { cwd: repo });
    writeFileSync(join(repo, "tracked.txt"), "base\n");
    execFileSync("git", ["add", "tracked.txt"], { cwd: repo });
    execFileSync("git", ["commit", "-qm", "init"], { cwd: repo });

    const requestedWorkdirs: Array<string | undefined> = [];
    const bashWorkdirs: string[] = [];
    const sessionDir = join(makeTempDir(), "session");
    let call = 0;
    const fetchImpl: FetchLike = async (_input, init) => {
      call += 1;
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string }> };
      if (call === 1) {
        expect(body.messages.some((message) => message.role === "tool")).toBe(false);
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "c1",
                    type: "function",
                    function: {
                      name: "bash",
                      arguments: JSON.stringify({
                        command: "printf 'edited\\n' > tracked.txt && printf 'new\\n' > added.txt",
                        description: "edit files",
                      }),
                    },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 5 },
        });
      }
      return Response.json(CHAT_COMPLETED);
    };

    const outcome = await runDelegate(
      { task: "edit tracked.txt and add added.txt", workdir: repo, isolation: "worktree" },
      new AbortController().signal,
      {
        env: {
          SUBZERO_PROVIDER: "openai-chat",
          SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
          SUBZERO_API_KEY: "test",
        },
        fetchImpl,
        resolveWorkdir: (requested) => {
          requestedWorkdirs.push(requested);
          if (requested !== repo) {
            throw new Error("outside the allowed workspace");
          }
          return repo;
        },
        createExecBash: (effectiveWorkdir) => {
          bashWorkdirs.push(effectiveWorkdir);
          return async (request) => {
            execFileSync("bash", ["-c", request.command], { cwd: effectiveWorkdir });
            return { type: "exited", output: "", exitCode: 0 };
          };
        },
        sessionDirFor: () => sessionDir,
      },
    );

    expect(requestedWorkdirs).toEqual([repo]);
    expect(bashWorkdirs).toEqual([join(sessionDir, "worktree")]);
    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain("worktree_changed_files: added.txt, tracked.txt");
    expect(outcome.text).toContain(`patch: ${join(sessionDir, "changes.patch")}`);
    expect(outcome.text).toContain(`worktree: ${join(sessionDir, "worktree")}`);
    expect(readFileSync(join(repo, "tracked.txt"), "utf8")).toBe("base\n");
    expect(existsSync(join(sessionDir, "worktree", "added.txt"))).toBe(true);
    execFileSync("git", ["apply", "--check", join(sessionDir, "changes.patch")], { cwd: repo });
    execFileSync("git", ["worktree", "remove", "--force", realpathSync(join(sessionDir, "worktree"))], {
      cwd: repo,
    });
  });

  it("removes clean worktrees after completion", async () => {
    const repo = makeTempDir();
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@subzero.local"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Subzero Test"], { cwd: repo });
    writeFileSync(join(repo, "tracked.txt"), "base\n");
    execFileSync("git", ["add", "tracked.txt"], { cwd: repo });
    execFileSync("git", ["commit", "-qm", "init"], { cwd: repo });
    const sessionDir = join(makeTempDir(), "session");

    const outcome = await runDelegate(
      { task: "inspect only", workdir: repo, isolation: "worktree" },
      new AbortController().signal,
      {
        env: {
          SUBZERO_PROVIDER: "openai-chat",
          SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
          SUBZERO_API_KEY: "test",
        },
        fetchImpl: makeFetch(() => Response.json(CHAT_COMPLETED)),
        sessionDirFor: () => sessionDir,
      },
    );
    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain("worktree_changed_files: none");
    expect(existsSync(join(sessionDir, "worktree"))).toBe(false);
  });

  it("stops at max_duration_s with a non-error outcome", async () => {
    const workdir = makeTempDir();
    const outcome = await runDelegate(
      { task: "loop", workdir, max_duration_s: 1 },
      new AbortController().signal,
      {
        env: {
          SUBZERO_PROVIDER: "openai-chat",
          SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
          SUBZERO_API_KEY: "test",
        },
        fetchImpl: makeFetch(() =>
          Response.json({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "c1",
                      type: "function",
                      function: {
                        name: "bash",
                        arguments: JSON.stringify({ command: "sleep 1.1", description: "wait" }),
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
        ),
      },
    );
    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain("status: max_duration");
    expect(outcome.text).toContain("max_duration_s=1 reached");
  }, 10_000);

  it("prunes stale sessions older than 7 days before running", async () => {
    const workdir = makeTempDir();
    const root = sessionRootDir();
    const stale = join(root, "subzero-test-stale-session");
    mkdirSync(stale, { recursive: true });
    writeFileSync(join(stale, "transcript.json"), "{}");
    const oldDate = new Date(Date.now() - DEFAULT_SESSION_TTL_MS - 60_000);
    utimesSync(join(stale, "transcript.json"), oldDate, oldDate);
    try {
      await runDelegate({ task: "run", workdir }, new AbortController().signal, {
        env: {
          SUBZERO_PROVIDER: "openai-chat",
          SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
          SUBZERO_API_KEY: "test",
        },
        fetchImpl: makeFetch(() => Response.json(CHAT_COMPLETED)),
      });
      expect(existsSync(stale)).toBe(false);
    } finally {
      rmSync(stale, { recursive: true, force: true });
    }
  });
});
