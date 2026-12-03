import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { InstalledPluginsFileSchema, McpJsonFileSchema } from "../src/index.js";
import type { InstalledPluginsFile } from "../src/index.js";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INSTALL_PATH = join(PLUGIN_ROOT, "scripts/install.mjs");

interface InstallRunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const UserConfigSchema = z.object({
  routeAgent: z.boolean().optional(),
  fromAgents: z.array(z.string()).optional(),
});

function ensureBuilt(): void {
  if (!existsSync(join(PLUGIN_ROOT, "dist", "mcp-server.js"))) {
    execFileSync("pnpm", ["-C", PLUGIN_ROOT, "build"], { stdio: "pipe" });
  }
}

function runInstall(args: readonly string[], home: string): Promise<InstallRunResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [INSTALL_PATH, ...args], {
      env: { ...process.env, KIMI_CODE_HOME: home },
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
  });
}

function readInstalled(home: string): InstalledPluginsFile {
  return InstalledPluginsFileSchema.parse(
    JSON.parse(readFileSync(join(home, "plugins/installed.json"), "utf8")),
  );
}

describe("scripts/install.mjs", () => {
  const tempDirs: string[] = [];

  const makeHome = (): string => {
    const home = mkdtempSync(join(tmpdir(), "subzero-kimi-install-"));
    tempDirs.push(home);
    return home;
  };

  beforeAll(() => {
    ensureBuilt();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("installs into an isolated KIMI_CODE_HOME with plugin payload, installed.json, and canonical mcp.json", async () => {
    const home = makeHome();
    const result = await runInstall([], home);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");

    const managedRoot = join(home, "plugins/managed/subzero");
    for (const entry of [
      "kimi.plugin.json",
      "agents/freehand.md",
      "skills/freehand/SKILL.md",
      "hooks/pre-tool-use.mjs",
      "dist/mcp-server.js",
    ]) {
      expect(existsSync(join(managedRoot, entry))).toBe(true);
    }

    const installed = readInstalled(home);
    expect(installed.version).toBe(1);
    expect(installed.plugins).toHaveLength(1);
    const record = installed.plugins[0];
    expect(record?.id).toBe("subzero");
    expect(record?.root).toBe(realpathSync(managedRoot));
    expect(record?.source).toBe("local-path");
    expect(record?.origin).toBe("custom");
    expect(record?.enabled).toBe(true);
    expect(record?.state).toBe("ok");
    expect(record?.capabilities?.mcpServers?.subzero?.enabled).toBe(false);
    expect(record?.manifest?.skills).toBe("./skills");

    const mcp = McpJsonFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    const serverEntry = mcp.mcpServers.subzero?.args?.[0] ?? "";
    expect(isAbsolute(serverEntry)).toBe(true);
    expect(existsSync(serverEntry)).toBe(true);
    expect(mcp.mcpServers.subzero?.toolTimeoutMs).toBe(3600000);
    expect(existsSync(join(home, "subzero.json"))).toBe(false);

    const managedEntries = readdirSync(join(home, "plugins/managed"));
    expect(managedEntries).toEqual(["subzero"]);
  });

  it("upserts the subzero record while preserving other plugins, enabled state, installedAt, and mcp servers", async () => {
    const home = makeHome();
    mkdirSync(join(home, "plugins"), { recursive: true });
    const otherPlugin = {
      id: "other-plugin",
      root: "/tmp/other-plugin",
      enabled: true,
      installedAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    };
    writeFileSync(
      join(home, "plugins/installed.json"),
      JSON.stringify({
        version: 1,
        plugins: [
          otherPlugin,
          {
            id: "subzero",
            root: "/old/subzero",
            enabled: false,
            installedAt: "2025-02-01T00:00:00.000Z",
            updatedAt: "2025-02-01T00:00:00.000Z",
          },
        ],
      }),
    );
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          existing: { transport: "stdio", command: "echo", args: ["ok"] },
          subzero: { transport: "stdio", command: "node", args: ["/old/mcp-server.js"] },
        },
      }),
    );

    const first = await runInstall([], home);
    expect(first.code).toBe(0);
    const firstInstalled = readInstalled(home);
    expect(firstInstalled.plugins).toHaveLength(2);
    expect(firstInstalled.plugins.find((p) => p.id === "other-plugin")).toEqual(otherPlugin);
    const firstSubzero = firstInstalled.plugins.find((p) => p.id === "subzero");
    expect(firstSubzero?.enabled).toBe(false);
    expect(firstSubzero?.installedAt).toBe("2025-02-01T00:00:00.000Z");
    expect(firstSubzero?.root).toBe(realpathSync(join(home, "plugins/managed/subzero")));

    const mcp = McpJsonFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    expect(mcp.mcpServers.existing).toEqual({ transport: "stdio", command: "echo", args: ["ok"] });

    await new Promise((resolveWait) => setTimeout(resolveWait, 10));
    const second = await runInstall([], home);
    expect(second.code).toBe(0);
    const secondInstalled = readInstalled(home);
    const secondSubzero = secondInstalled.plugins.find((p) => p.id === "subzero");
    expect(secondInstalled.plugins).toHaveLength(2);
    expect(secondSubzero?.installedAt).toBe(firstSubzero?.installedAt);
    expect(Date.parse(secondSubzero?.updatedAt ?? "")).toBeGreaterThanOrEqual(
      Date.parse(firstSubzero?.updatedAt ?? ""),
    );
    expect(readdirSync(join(home, "plugins/managed"))).toEqual(["subzero"]);
  });

  it("supports --route-agent and --no-mcp flags", async () => {
    const home = makeHome();
    writeFileSync(join(home, "subzero.json"), JSON.stringify({ fromAgents: ["coder"], routeAgent: false }));
    writeFileSync(join(home, "mcp.json"), JSON.stringify({ mcpServers: {} }));

    const result = await runInstall(["--route-agent", "--no-mcp"], home);
    expect(result.code).toBe(0);
    const config = UserConfigSchema.parse(JSON.parse(readFileSync(join(home, "subzero.json"), "utf8")));
    expect(config.routeAgent).toBe(true);
    expect(config.fromAgents).toEqual(["coder"]);

    const mcp = McpJsonFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    expect(mcp.mcpServers.subzero).toBeUndefined();
    const record = readInstalled(home).plugins.find((p) => p.id === "subzero");
    expect(record?.capabilities?.mcpServers?.subzero).toBeUndefined();
  });

  it("fails cleanly on malformed mcp.json without modifying installed.json", async () => {
    const home = makeHome();
    writeFileSync(join(home, "mcp.json"), "{broken");
    const result = await runInstall([], home);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Invalid JSON");
    expect(result.stderr).toContain("mcp.json");
    expect(existsSync(join(home, "plugins/installed.json"))).toBe(false);
  });
});
