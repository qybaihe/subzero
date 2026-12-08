import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { PreToolUseDenyOutputSchema } from "../src/index.js";

const HOOK_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../hooks/pre-tool-use.mjs");
const EXPECTED_REASON =
  "Subzero routed this delegation to the minimal FreeHand loop. Call mcp__subzero__delegate with { task: <complete self-contained task prompt>, workdir: <current workspace path> } instead of Agent/AgentSwarm.";

interface HookRunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runHook(payload: unknown, env: Record<string, string> = {}): Promise<HookRunResult> {
  return new Promise((resolvePromise, reject) => {
    const baseEnv = { ...process.env };
    delete baseEnv.SUBZERO_POLICY;
    const child = spawn(process.execPath, [HOOK_PATH], {
      env: { ...baseEnv, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolvePromise({ code, stdout, stderr }));
    child.stdin.end(typeof payload === "string" ? payload : JSON.stringify(payload));
  });
}

function agentPayload(toolInput: Record<string, unknown>, toolName = "Agent"): Record<string, unknown> {
  return {
    hook_event_name: "PreToolUse",
    session_id: "session_test",
    cwd: "/tmp/project",
    tool_name: toolName,
    tool_input: toolInput,
    tool_call_id: "tool_1",
  };
}

describe("PreToolUse hook", () => {
  const tempHomes: string[] = [];

  const makeKimiHome = (config?: Record<string, unknown>): string => {
    const home = mkdtempSync(join(tmpdir(), "subzero-kimi-home-"));
    tempHomes.push(home);
    if (config !== undefined) {
      writeFileSync(join(home, "subzero.json"), JSON.stringify(config));
    }
    return home;
  };

  afterEach(() => {
    for (const dir of tempHomes.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes through by default when routing is not enabled", async () => {
    const home = makeKimiHome();
    const result = await runHook(agentPayload({ prompt: "fix bug", description: "fix", subagent_type: "coder" }), {
      KIMI_CODE_HOME: home,
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
  });

  it("denies Agent with permissionDecisionReason redirecting to mcp__subzero__delegate when enabled via env var", async () => {
    const home = makeKimiHome();
    const input = { prompt: "fix bug", description: "fix", subagent_type: "coder", run_in_background: false };
    const result = await runHook(agentPayload(input), {
      KIMI_CODE_HOME: home,
      SUBZERO_KIMI_ROUTE_AGENT: "1",
    });
    expect(result.code).toBe(0);
    const parsed = PreToolUseDenyOutputSchema.parse(JSON.parse(result.stdout));
    expect(parsed).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: EXPECTED_REASON,
      },
    });
    expect(parsed.hookSpecificOutput).not.toHaveProperty("updatedInput");
  });

  it("denies Agent calls that omit subagent_type", async () => {
    const home = makeKimiHome();
    const result = await runHook(agentPayload({ prompt: "investigate", description: "investigate" }), {
      KIMI_CODE_HOME: home,
      SUBZERO_KIMI_ROUTE_AGENT: "true",
    });
    const parsed = PreToolUseDenyOutputSchema.parse(JSON.parse(result.stdout));
    expect(parsed.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain("mcp__subzero__delegate");
  });

  it("supports user-level subzero.json opt-in and env var opt-out precedence", async () => {
    const home = makeKimiHome({ routeAgent: true, targetAgent: "freehand" });
    const enabled = await runHook(agentPayload({ prompt: "p", description: "d" }), { KIMI_CODE_HOME: home });
    expect(enabled.stdout).toContain('"permissionDecision":"deny"');

    const disabled = await runHook(agentPayload({ prompt: "p", description: "d" }), {
      KIMI_CODE_HOME: home,
      SUBZERO_KIMI_ROUTE_AGENT: "0",
    });
    expect(disabled.code).toBe(0);
    expect(disabled.stdout).toBe("");
  });

  it("never hijacks explore, plan, custom agents, freehand fallback, or resumed agents", async () => {
    const home = makeKimiHome({ routeAgent: true });
    for (const input of [
      { prompt: "p", description: "d", subagent_type: "explore" },
      { prompt: "p", description: "d", subagent_type: "plan" },
      { prompt: "p", description: "d", subagent_type: "reviewer" },
      { prompt: "p", description: "d", resume: "agent-123" },
      { prompt: "p", description: "d", subagent_type: "freehand" },
    ]) {
      const result = await runHook(agentPayload(input), { KIMI_CODE_HOME: home });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
    }
  });

  it("denies AgentSwarm item spawns but passes through resume-only swarms", async () => {
    const home = makeKimiHome({ routeAgent: true });
    const swarm = await runHook(
      agentPayload({ description: "parallel", prompt_template: "do {{item}}", items: ["a", "b"] }, "AgentSwarm"),
      { KIMI_CODE_HOME: home },
    );
    const parsed = PreToolUseDenyOutputSchema.parse(JSON.parse(swarm.stdout));
    expect(parsed.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toBe(EXPECTED_REASON);

    const resumeOnly = await runHook(
      agentPayload({ description: "resume", resume_agent_ids: { "agent-1": "continue" } }, "AgentSwarm"),
      { KIMI_CODE_HOME: home },
    );
    expect(resumeOnly.stdout).toBe("");
  });

  it("honors allowedModels and deniedModels routing policy", async () => {
    const home = makeKimiHome({
      routeAgent: true,
      allowedModels: ["kimi-k3"],
      deniedModels: ["kimi-k3-mini"],
    });
    const allowed = await runHook(agentPayload({ prompt: "p", description: "d", model: "moonshot/kimi-k3" }), {
      KIMI_CODE_HOME: home,
    });
    expect(allowed.stdout).toContain('"permissionDecision":"deny"');

    const denied = await runHook(agentPayload({ prompt: "p", description: "d", model: "kimi-k3-mini" }), {
      KIMI_CODE_HOME: home,
    });
    expect(denied.stdout).toBe("");

    const unlisted = await runHook(agentPayload({ prompt: "p", description: "d", model: "gpt-6-astra" }), {
      KIMI_CODE_HOME: home,
    });
    expect(unlisted.stdout).toBe("");
  });

  it("passes through known lower-tier models by default instead of rerouting into a bypassed MCP run", async () => {
    const home = makeKimiHome({ routeAgent: true });
    const lowerTierModels = [
      "deepseek-chat",
      "deepseek-v3",
      "deepseek-v4-flash",
      "deepseek-v4.1-flash",
      "claude-sonnet-4-5",
      "claude-sonnet-5-5",
      "claude-haiku-4-5",
      "claude-haiku-5-5",
      "gpt-5-mini",
      "gpt-6-mini",
      "gpt-6-sol",
      "gpt-6.2-sol",
      "kimi-k2",
      "kimi-k2-code",
      "kimi-k2.7-code",
      "gemini-2.5-flash",
      "gemini-4-flash",
      "gemini-4-hydrogen",
    ];
    for (const model of lowerTierModels) {
      const result = await runHook(agentPayload({ prompt: "p", description: "d", model }), {
        KIMI_CODE_HOME: home,
      });
      expect(result.stdout, model).toBe("");
    }

    for (const model of ["kimi-k3", "kimi-k3.1-pro", "claude-opus-4-6", "gpt-6-astra", "deepseek-reasoner"]) {
      const result = await runHook(agentPayload({ prompt: "p", description: "d", model }), {
        KIMI_CODE_HOME: home,
      });
      expect(result.stdout, model).toContain('"permissionDecision":"deny"');
    }
  });

  it("matches model patterns across colon and underscore boundaries consistently with core policy", async () => {
    const home = makeKimiHome({ routeAgent: true });
    for (const model of ["anthropic:claude-sonnet-4-5", "claude-sonnet-4-5_20250929", "moonshot:kimi-k2_0905"]) {
      const result = await runHook(agentPayload({ prompt: "p", description: "d", model }), {
        KIMI_CODE_HOME: home,
      });
      expect(result.stdout, model).toBe("");
    }

    const allowedHome = makeKimiHome({ routeAgent: true, allowedModels: ["custom-k3"] });
    for (const model of ["vendor:custom-k3", "custom-k3_v2", "custom-k3.extra"]) {
      const result = await runHook(agentPayload({ prompt: "p", description: "d", model }), {
        KIMI_CODE_HOME: allowedHome,
      });
      expect(result.stdout, model).toContain('"permissionDecision":"deny"');
    }
  });

  it("routes lower-tier models when policy is always or allowedModels explicitly matches them", async () => {
    const envHome = makeKimiHome({ routeAgent: true });
    const viaEnv = await runHook(agentPayload({ prompt: "p", description: "d", model: "deepseek-chat" }), {
      KIMI_CODE_HOME: envHome,
      SUBZERO_POLICY: "always",
    });
    expect(viaEnv.stdout).toContain('"permissionDecision":"deny"');

    const fileHome = makeKimiHome({ routeAgent: true, policy: "always" });
    const viaFile = await runHook(agentPayload({ prompt: "p", description: "d", model: "kimi-k2" }), {
      KIMI_CODE_HOME: fileHome,
    });
    expect(viaFile.stdout).toContain('"permissionDecision":"deny"');

    const allowedHome = makeKimiHome({ routeAgent: true, allowedModels: ["claude-haiku-4-5"] });
    const viaAllowed = await runHook(
      agentPayload({ prompt: "p", description: "d", model: "claude-haiku-4-5" }),
      { KIMI_CODE_HOME: allowedHome },
    );
    expect(viaAllowed.stdout).toContain('"permissionDecision":"deny"');
  });

  it("warns on malformed config or stdin JSON while failing open and stays silent on missing config", async () => {
    const badConfigHome = makeKimiHome();
    writeFileSync(join(badConfigHome, "subzero.json"), "{broken config");
    const configResult = await runHook(agentPayload({ prompt: "p", description: "d" }), {
      KIMI_CODE_HOME: badConfigHome,
    });
    expect(configResult.code).toBe(0);
    expect(configResult.stdout).toBe("");
    expect(configResult.stderr).toContain("subzero.json");
    expect(configResult.stderr).toMatch(/malformed JSON/i);

    const goodHome = makeKimiHome({ routeAgent: true });
    const stdinResult = await runHook("{not json", { KIMI_CODE_HOME: goodHome });
    expect(stdinResult.code).toBe(0);
    expect(stdinResult.stdout).toBe("");
    expect(stdinResult.stderr).toMatch(/malformed stdin JSON/i);

    const missingHome = join(makeKimiHome(), "does-not-exist");
    const missingResult = await runHook(agentPayload({ prompt: "p", description: "d" }), {
      KIMI_CODE_HOME: missingHome,
    });
    expect(missingResult.code).toBe(0);
    expect(missingResult.stdout).toBe("");
    expect(missingResult.stderr).toBe("");
  });

  it("fails open with empty output on non-delegation tools, malformed JSON, and wrong events", async () => {
    const home = makeKimiHome({ routeAgent: true });
    for (const payload of [
      agentPayload({ command: "ls" }, "Bash"),
      "{not json",
      "",
      "[]",
      { hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { prompt: "p" } },
      { hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: "not-an-object" },
    ]) {
      const result = await runHook(payload, { KIMI_CODE_HOME: home });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
    }
  });
});
