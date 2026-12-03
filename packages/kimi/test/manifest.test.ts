import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  KimiPluginManifestSchema,
  McpJsonFileSchema,
  parseAgentFrontmatter,
  parseKimiPluginManifest,
  parseMcpJsonFile,
} from "../src/index.js";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("@subzero/kimi plugin manifest", () => {
  it("declares valid agents, hooks, and mcpServers in kimi.plugin.json", () => {
    const raw = readFileSync(join(PLUGIN_ROOT, "kimi.plugin.json"), "utf8");
    const manifest = parseKimiPluginManifest(raw);
    expect(manifest.name).toBe("subzero");
    expect(manifest.agents).toBe("./agents/");
    expect(manifest.hooks).toEqual([
      {
        event: "PreToolUse",
        matcher: "^(Agent|AgentSwarm)$",
        command: "node ./hooks/pre-tool-use.mjs",
        timeout: 5,
      },
    ]);
    const server = manifest.mcpServers?.subzero;
    expect(server).toBeDefined();
    expect(server?.command).toBe("node");
    expect(server?.deferred).toBe(false);
    expect(server?.toolTimeoutMs).toBeGreaterThanOrEqual(1_800_000);
    expect(server?.args?.[0]).toMatch(/@subzero\/mcp\/dist\/index\.js$/);
    expect(() => KimiPluginManifestSchema.parse({ name: "bad name!" })).toThrow();
  });

  it("wires mcp.json consistently with the plugin manifest and resolves the built MCP entry", () => {
    const mcpFile = parseMcpJsonFile(readFileSync(join(PLUGIN_ROOT, "mcp.json"), "utf8"));
    const manifest = parseKimiPluginManifest(readFileSync(join(PLUGIN_ROOT, "kimi.plugin.json"), "utf8"));
    expect(mcpFile.mcpServers.subzero).toEqual(manifest.mcpServers?.subzero);
    expect(() => McpJsonFileSchema.parse({ mcpServers: { subzero: { command: "" } } })).toThrow();

    const relativeEntry = mcpFile.mcpServers.subzero?.args?.[0];
    expect(relativeEntry).toBeDefined();
    if (relativeEntry !== undefined) {
      const resolvedEntry = join(PLUGIN_ROOT, relativeEntry);
      expect(existsSync(resolvedEntry)).toBe(true);
      expect(realpathSync(resolvedEntry)).toBe(
        realpathSync(resolve(PLUGIN_ROOT, "../mcp/dist/index.js")),
      );
    }
  });

  it("declares the freehand agent with Bash-only tools and a self-contained handoff contract", () => {
    const raw = readFileSync(join(PLUGIN_ROOT, "agents/freehand.md"), "utf8");
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    expect(match).not.toBeNull();
    const frontmatter = parseAgentFrontmatter(match?.[1] ?? "");
    const body = (match?.[2] ?? "").trim();
    expect(frontmatter.name).toBe("freehand");
    expect(frontmatter.tools).toEqual(["Bash"]);
    expect(frontmatter.override).toBeUndefined();
    expect(frontmatter.description.length).toBeGreaterThan(20);
    expect(body).toContain("Your final message is the entire handoff");
    expect(body).toContain("**Summary**");
    expect(body).toContain("**Verification**");
    expect(body).not.toContain("${base_prompt}");
  });

  it("ships an executable zero-dependency PreToolUse hook", () => {
    const hookPath = join(PLUGIN_ROOT, "hooks/pre-tool-use.mjs");
    const source = readFileSync(hookPath, "utf8");
    const imports = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const specifier of imports) {
      expect(specifier?.startsWith("node:")).toBe(true);
    }
  });
});
