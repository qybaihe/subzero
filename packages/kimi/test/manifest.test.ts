import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  KimiPluginManifestSchema,
  McpJsonFileSchema,
  parseAgentFrontmatter,
  parseKimiPluginManifest,
  parseMcpJsonFile,
  parseSkillFrontmatter,
} from "../src/index.js";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLED_SERVER_ENTRY = "./dist/mcp-server.js";

const PackageJsonSchema = z.object({
  files: z.array(z.string().min(1)).min(1),
});

const RpcResponseSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.number().int(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

const InitializeResultSchema = z.object({
  protocolVersion: z.string(),
  serverInfo: z.object({ name: z.literal("subzero") }),
});

const ToolsListResultSchema = z.object({
  tools: z.array(z.object({ name: z.string() })).min(1),
});

function ensureBuilt(): void {
  if (!existsSync(join(PLUGIN_ROOT, "dist", "mcp-server.js"))) {
    execFileSync("pnpm", ["-C", PLUGIN_ROOT, "build"], { stdio: "pipe" });
  }
}

async function probeStdioServer(pluginDir: string): Promise<{
  readonly initialize: unknown;
  readonly tools: unknown;
  readonly stderr: string;
}> {
  const child = spawn(process.execPath, [BUNDLED_SERVER_ENTRY], {
    cwd: pluginDir,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: pluginDir,
      TMPDIR: process.env.TMPDIR ?? tmpdir(),
      SUBZERO_API_BASE: "http://127.0.0.1:1/v1",
      SUBZERO_MODEL: "test-model",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let buffer = "";
  let stderr = "";
  let streamError: Error | undefined;
  const responses = new Map<number, unknown>();
  const waiters = new Map<number, () => void>();

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (line.length === 0) {
        continue;
      }
      let decoded: unknown;
      try {
        decoded = JSON.parse(line);
      } catch {
        continue;
      }
      const parsed = RpcResponseSchema.safeParse(decoded);
      if (!parsed.success) {
        continue;
      }
      if (parsed.data.error !== undefined) {
        streamError = new Error(`MCP error ${parsed.data.error.code}: ${parsed.data.error.message}`);
        waiters.get(parsed.data.id)?.();
        continue;
      }
      responses.set(parsed.data.id, parsed.data.result);
      waiters.get(parsed.data.id)?.();
    }
  });

  const send = (message: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };

  const request = async (id: number, method: string, params?: Record<string, unknown>): Promise<unknown> => {
    send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    const deadline = Date.now() + 10_000;
    while (!responses.has(id)) {
      if (streamError !== undefined) {
        throw streamError;
      }
      if (child.exitCode !== null) {
        throw new Error(`MCP server exited early (${String(child.exitCode)}): ${stderr}`);
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for ${method}: ${stderr}`);
      }
      await new Promise<void>((resolveWait) => {
        const timer = setTimeout(resolveWait, 25);
        waiters.set(id, () => {
          clearTimeout(timer);
          resolveWait();
        });
      });
    }
    waiters.delete(id);
    return responses.get(id);
  };

  try {
    const initialize = await request(1, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "subzero-kimi-pack-test", version: "1.0.0" },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    const tools = await request(2, "tools/list");
    return { initialize, tools, stderr };
  } finally {
    child.kill("SIGTERM");
    await new Promise<void>((resolveExit) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolveExit();
        return;
      }
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolveExit();
      }, 2_000);
      child.once("close", () => {
        clearTimeout(timer);
        resolveExit();
      });
    });
  }
}

describe("@subzero/kimi plugin manifest", () => {
  const tempDirs: string[] = [];

  beforeAll(() => {
    ensureBuilt();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("declares valid agents, skills, hooks, and mcpServers in kimi.plugin.json", () => {
    const raw = readFileSync(join(PLUGIN_ROOT, "kimi.plugin.json"), "utf8");
    const manifest = parseKimiPluginManifest(raw);
    expect(manifest.name).toBe("subzero");
    expect(manifest.agents).toBe("./agents/");
    expect(manifest.skills).toBe("./skills");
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
    expect(server?.args).toEqual([BUNDLED_SERVER_ENTRY]);
    expect(() => KimiPluginManifestSchema.parse({ name: "bad name!" })).toThrow();
  });

  it("wires mcp.json consistently with the plugin manifest and resolves the bundled MCP entry", () => {
    const mcpFile = parseMcpJsonFile(readFileSync(join(PLUGIN_ROOT, "mcp.json"), "utf8"));
    const manifest = parseKimiPluginManifest(readFileSync(join(PLUGIN_ROOT, "kimi.plugin.json"), "utf8"));
    expect(mcpFile.mcpServers.subzero).toEqual(manifest.mcpServers?.subzero);
    expect(() => McpJsonFileSchema.parse({ mcpServers: { subzero: { command: "" } } })).toThrow();

    const relativeEntry = mcpFile.mcpServers.subzero?.args?.[0];
    expect(relativeEntry).toBe(BUNDLED_SERVER_ENTRY);
    expect(existsSync(join(PLUGIN_ROOT, BUNDLED_SERVER_ENTRY))).toBe(true);
  });

  it("runs the copied plugin bundle over stdio outside the monorepo without node_modules", async () => {
    const sandbox = mkdtempSync(join(tmpdir(), "subzero-kimi-pack-"));
    tempDirs.push(sandbox);
    const installedRoot = join(sandbox, "plugins", "managed", "subzero");
    mkdirSync(installedRoot, { recursive: true });

    const pkg = PackageJsonSchema.parse(JSON.parse(readFileSync(join(PLUGIN_ROOT, "package.json"), "utf8")));
    for (const entry of [...pkg.files, "package.json"]) {
      cpSync(join(PLUGIN_ROOT, entry), join(installedRoot, entry), { recursive: true });
    }
    expect(existsSync(join(installedRoot, "node_modules"))).toBe(false);

    const manifest = parseKimiPluginManifest(readFileSync(join(installedRoot, "kimi.plugin.json"), "utf8"));
    expect(manifest.mcpServers?.subzero?.args).toEqual([BUNDLED_SERVER_ENTRY]);

    const { initialize, tools, stderr } = await probeStdioServer(installedRoot);
    expect(InitializeResultSchema.parse(initialize).serverInfo.name).toBe("subzero");
    const listed = ToolsListResultSchema.parse(tools);
    expect(listed.tools.map((tool) => tool.name)).toContain("delegate");
    expect(stderr).not.toContain("Cannot find package");
    expect(stderr).not.toContain("ERR_MODULE_NOT_FOUND");
  }, 20_000);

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

  it("declares the freehand skill with valid frontmatter and mcp__subzero__delegate instructions", () => {
    const raw = readFileSync(join(PLUGIN_ROOT, "skills/freehand/SKILL.md"), "utf8");
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    expect(match).not.toBeNull();
    const frontmatter = parseSkillFrontmatter(match?.[1] ?? "");
    const body = (match?.[2] ?? "").trim();
    expect(frontmatter.name).toBe("freehand");
    expect(frontmatter.description).toContain("mcp__subzero__delegate");
    expect(body).toContain("mcp__subzero__delegate");
    expect(body).toContain('"workdir"');
    expect(body).toContain('"task"');
    expect(body).toContain("@subzero/core");
    expect(body).toContain('subagent_type="freehand"');
    expect(() => parseSkillFrontmatter("description: missing name")).toThrow();
  });

  it("includes skills and scripts in package.json files", () => {
    const pkg = PackageJsonSchema.parse(JSON.parse(readFileSync(join(PLUGIN_ROOT, "package.json"), "utf8")));
    expect(pkg.files).toContain("skills");
    expect(pkg.files).toContain("scripts");
  });

  it.each(["hooks/pre-tool-use.mjs", "scripts/install.mjs"])(
    "ships %s as an executable zero-dependency Node script",
    (relativePath) => {
      const scriptPath = join(PLUGIN_ROOT, relativePath);
      const source = readFileSync(scriptPath, "utf8");
      expect(source.startsWith("#!/usr/bin/env node\n")).toBe(true);
      expect(() => accessSync(scriptPath, constants.X_OK)).not.toThrow();
      const imports = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      expect(imports.length).toBeGreaterThan(0);
      for (const specifier of imports) {
        expect(specifier?.startsWith("node:")).toBe(true);
      }
    },
  );
});
