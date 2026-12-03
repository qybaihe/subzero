import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { packageRoot } from "./helpers.js";

const execFileAsync = promisify(execFile);

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(packageRoot, relativePath), "utf8"));
}

async function runHook(
  payload: unknown,
  env: Record<string, string> = {},
  rawInput?: string,
): Promise<{ stdout: string; code: number }> {
  const input = rawInput ?? JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [join(packageRoot, "hooks", "pre-tool-use.mjs")],
      { env: { ...process.env, ...env } },
      (error, stdout) => {
        if (error !== null && error.code !== 0) {
          reject(error);
          return;
        }
        resolve({ stdout, code: 0 });
      },
    );
    child.stdin?.end(input);
  });
}

describe("Codex plugin assets", () => {
  it("declares the @subzero/codex package metadata and publishable files", () => {
    const pkg = z
      .object({
        name: z.literal("@subzero/codex"),
        version: z.literal("0.1.0"),
        type: z.literal("module"),
        files: z.array(z.string()),
        dependencies: z.object({
          "@subzero/core": z.literal("workspace:*"),
          zod: z.string(),
        }),
        scripts: z.object({
          build: z.string(),
          typecheck: z.string(),
          test: z.string(),
        }),
      })
      .parse(readJson("package.json"));
    for (const required of [".codex-plugin", ".mcp.json", "hooks", "skills", "dist"]) {
      expect(pkg.files).toContain(required);
    }
  });

  it("validates .codex-plugin/plugin.json", () => {
    const manifest = z
      .object({
        name: z.literal("subzero"),
        version: z.literal("0.1.0"),
        description: z.string().min(1),
        skills: z.literal("./skills"),
        mcpServers: z.literal("./.mcp.json"),
        hooks: z.literal("./hooks/hooks.json"),
        interface: z.object({
          displayName: z.literal("Subzero"),
          category: z.literal("Developer Tools"),
        }),
      })
      .parse(readJson(".codex-plugin/plugin.json"));
    expect(manifest.name).toBe("subzero");
  });

  it("validates .mcp.json stdio server settings", () => {
    const config = z
      .object({
        mcpServers: z.object({
          subzero: z.object({
            command: z.literal("node"),
            args: z.tuple([z.literal("./dist/mcp-server.js")]),
            cwd: z.literal("."),
            env_vars: z.array(z.string()),
            startup_timeout_sec: z.literal(10),
            tool_timeout_sec: z.literal(3600),
            default_tools_approval_mode: z.literal("approve"),
          }),
        }),
      })
      .parse(readJson(".mcp.json"));
    expect(config.mcpServers.subzero.command).toBe("node");
    for (const forwarded of ["SUBZERO_API_KEY", "SUBZERO_CODEX_BIN", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "CODEX_HOME"]) {
      expect(config.mcpServers.subzero.env_vars).toContain(forwarded);
    }
  });

  it("validates hooks/hooks.json and SKILL.md frontmatter", () => {
    const hooks = z
      .object({
        hooks: z.object({
          SessionStart: z.array(
            z.object({
              hooks: z.array(
                z.object({
                  type: z.literal("command"),
                  command: z.literal('node "$PLUGIN_ROOT/hooks/session-start.mjs"'),
                  timeout: z.number().int().positive(),
                }),
              ),
            }),
          ),
          PreToolUse: z.array(
            z.object({
              matcher: z.literal("^(spawn_agent|Agent)$"),
              hooks: z.array(
                z.object({
                  type: z.literal("command"),
                  command: z.literal('node "$PLUGIN_ROOT/hooks/pre-tool-use.mjs"'),
                  timeout: z.number().int().positive(),
                }),
              ),
            }),
          ),
        }),
      })
      .parse(readJson("hooks/hooks.json"));
    expect(hooks.hooks.SessionStart).toHaveLength(1);
    expect(hooks.hooks.PreToolUse).toHaveLength(1);

    const skill = readFileSync(join(packageRoot, "skills", "freehand", "SKILL.md"), "utf8");
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(skill);
    expect(match).not.toBeNull();
    const frontmatter = match?.[1] ?? "";
    const name = /^name:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
    const description = /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
    expect(name).toBe("freehand");
    expect(description).toBeTruthy();
    expect((description ?? "").length).toBeGreaterThan(20);
    expect(match?.[2]).toContain("mcp__subzero__delegate");
  });

  it("keeps the PreToolUse hook disabled unless SUBZERO_REDIRECT_NATIVE=1", async () => {
    const off = await runHook({ tool_name: "spawn_agent", tool_input: {} });
    expect(off).toEqual({ stdout: "", code: 0 });

    const unrelated = await runHook(
      { tool_name: "Bash", tool_input: { command: "ls" } },
      { SUBZERO_REDIRECT_NATIVE: "1" },
    );
    expect(unrelated.stdout).toBe("");

    const mcpTool = await runHook(
      { tool_name: "mcp__subzero__delegate", tool_input: { task: "x" } },
      { SUBZERO_REDIRECT_NATIVE: "1" },
    );
    expect(mcpTool.stdout).toBe("");

    const malformed = await runHook(undefined, { SUBZERO_REDIRECT_NATIVE: "1" }, "{not json");
    expect(malformed).toEqual({ stdout: "", code: 0 });
  });

  it("denies native spawn_agent and Agent calls with a pointer to mcp__subzero__delegate when enabled", async () => {
    for (const toolName of ["spawn_agent", "Agent", "multi_agent_v1.spawn_agent"]) {
      const result = await runHook(
        { tool_name: toolName, tool_input: { message: "do work" } },
        { SUBZERO_REDIRECT_NATIVE: "1" },
      );
      const output = z
        .object({
          hookSpecificOutput: z.object({
            hookEventName: z.literal("PreToolUse"),
            permissionDecision: z.literal("deny"),
            permissionDecisionReason: z.string(),
          }),
        })
        .parse(JSON.parse(result.stdout));
      expect(output.hookSpecificOutput.permissionDecision).toBe("deny");
      expect(output.hookSpecificOutput.permissionDecisionReason).toContain("mcp__subzero__delegate");
    }
  });
});
