import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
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

const SubzeroMcpFileSchema = z.object({
  mcpServers: z
    .object({
      subzero: z
        .object({
          transport: z.literal("stdio"),
          command: z.string(),
          args: z.array(z.string()).optional(),
          enabled: z.boolean().optional(),
          deferred: z.boolean().optional(),
          startupTimeoutMs: z.number().optional(),
          toolTimeoutMs: z.number().optional(),
          env: z.record(z.string(), z.string()).optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough(),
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

  it("merges into an existing stdio mcpServers.subzero entry without wiping user settings", async () => {
    const home = makeHome();
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          subzero: {
            transport: "stdio",
            command: "node",
            args: ["/old/mcp-server.js"],
            enabled: false,
            deferred: true,
            toolTimeoutMs: 600000,
            env: {
              SUBZERO_PROVIDER: "anthropic",
              SUBZERO_MODEL: "claude-sonnet-5-5",
              SUBZERO_API_KEY: "sk-user-secret",
            },
            futureField: { keep: true },
          },
        },
      }),
    );

    const result = await runInstall([], home);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");

    const mcp = SubzeroMcpFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    const subzero = mcp.mcpServers.subzero;
    const managedRoot = realpathSync(join(home, "plugins/managed/subzero"));
    expect(subzero?.transport).toBe("stdio");
    expect(subzero?.command).toBe("node");
    expect(subzero?.args).toEqual([join(managedRoot, "dist", "mcp-server.js")]);
    expect(subzero?.enabled).toBe(false);
    expect(subzero?.deferred).toBe(true);
    expect(subzero?.startupTimeoutMs).toBe(30000);
    expect(subzero?.toolTimeoutMs).toBe(600000);
    expect(subzero?.env).toEqual({
      SUBZERO_PROVIDER: "anthropic",
      SUBZERO_MODEL: "claude-sonnet-5-5",
      SUBZERO_API_KEY: "sk-user-secret",
    });
    expect(subzero?.futureField).toEqual({ keep: true });
  });

  it("merges into an existing stdio mcpServers.subzero entry that omits transport", async () => {
    const home = makeHome();
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          subzero: {
            command: "node",
            args: ["/old/subzero/dist/mcp-server.js"],
            enabled: false,
            startupTimeoutMs: 45000,
            toolTimeoutMs: 600000,
            env: {
              SUBZERO_PROVIDER: "anthropic",
              SUBZERO_API_KEY: "sk-user-secret",
              SUBZERO_MODEL: "claude-sonnet-4-5",
            },
          },
        },
      }),
    );

    const result = await runInstall([], home);
    expect(result.code).toBe(0);
    const mcp = SubzeroMcpFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    const subzero = mcp.mcpServers.subzero;
    const managedRoot = realpathSync(join(home, "plugins/managed/subzero"));
    expect(subzero?.transport).toBe("stdio");
    expect(subzero?.args).toEqual([join(managedRoot, "dist", "mcp-server.js")]);
    expect(subzero?.enabled).toBe(false);
    expect(subzero?.startupTimeoutMs).toBe(45000);
    expect(subzero?.toolTimeoutMs).toBe(600000);
    expect(subzero?.env?.SUBZERO_API_KEY).toBe("sk-user-secret");
  });

  it("replaces a non-stdio mcpServers.subzero entry with a clean stdio config", async () => {
    const home = makeHome();
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          subzero: { transport: "http", url: "https://old.example.com/mcp" },
        },
      }),
    );

    const result = await runInstall([], home);
    expect(result.code).toBe(0);
    const mcp = SubzeroMcpFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    const managedRoot = realpathSync(join(home, "plugins/managed/subzero"));
    expect(mcp.mcpServers.subzero).toEqual({
      transport: "stdio",
      command: "node",
      args: [join(managedRoot, "dist", "mcp-server.js")],
      deferred: false,
      startupTimeoutMs: 30000,
      toolTimeoutMs: 3600000,
    });
  });

  it("serializes concurrent installer runs without ENOTEMPTY errors or orphaned staging directories", async () => {
    const home = makeHome();
    const results = await Promise.all(Array.from({ length: 6 }, () => runInstall(["--route-agent"], home)));
    for (const result of results) {
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
    }
    expect(readdirSync(join(home, "plugins/managed"))).toEqual(["subzero"]);
    expect(existsSync(join(home, "plugins/.subzero-install.lock"))).toBe(false);
    const installed = readInstalled(home);
    expect(installed.plugins).toHaveLength(1);
    expect(installed.plugins[0]?.id).toBe("subzero");
    const config = UserConfigSchema.parse(JSON.parse(readFileSync(join(home, "subzero.json"), "utf8")));
    expect(config.routeAgent).toBe(true);
  });

  it("reclaims a stale install lock left by a dead process", async () => {
    const home = makeHome();
    const pluginsDir = join(home, "plugins");
    mkdirSync(pluginsDir, { recursive: true });
    const deadPid = Number(
      execFileSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], {
        encoding: "utf8",
      }),
    );
    writeFileSync(join(pluginsDir, ".subzero-install.lock"), String(deadPid));

    const result = await runInstall([], home);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(existsSync(join(pluginsDir, ".subzero-install.lock"))).toBe(false);
    expect(readInstalled(home).plugins).toHaveLength(1);
  });

  it("waits for a live install lock holder and preserves updates written before acquisition", async () => {
    const home = makeHome();
    const pluginsDir = join(home, "plugins");
    mkdirSync(pluginsDir, { recursive: true });
    const lockPath = join(pluginsDir, ".subzero-install.lock");
    writeFileSync(lockPath, String(process.pid));

    const installPromise = runInstall([], home);
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    expect(existsSync(join(home, "plugins/managed"))).toBe(false);
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          subzero: {
            transport: "stdio",
            command: "node",
            args: ["/old/mcp-server.js"],
            enabled: false,
            env: { SUBZERO_API_KEY: "sk-live-lock" },
          },
        },
      }),
    );
    rmSync(lockPath);

    const result = await installPromise;
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(existsSync(lockPath)).toBe(false);
    const mcp = SubzeroMcpFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    expect(mcp.mcpServers.subzero?.enabled).toBe(false);
    expect(mcp.mcpServers.subzero?.env).toEqual({ SUBZERO_API_KEY: "sk-live-lock" });
  });

  it("preserves external installed.json and mcp.json writes made during the managed copy", async () => {
    const home = makeHome();
    const installPromise = runInstall([], home);
    const managedDir = join(home, "plugins/managed");
    const deadline = Date.now() + 10_000;
    let observedCopy = false;
    while (Date.now() < deadline) {
      if (existsSync(managedDir) && readdirSync(managedDir).length > 0) {
        observedCopy = true;
        break;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 2));
    }
    expect(observedCopy).toBe(true);
    mkdirSync(join(home, "plugins"), { recursive: true });
    writeFileSync(
      join(home, "plugins/installed.json"),
      JSON.stringify({
        version: 1,
        plugins: [
          {
            id: "concurrent-plugin",
            root: "/tmp/concurrent-plugin",
            enabled: true,
            installedAt: "2025-03-01T00:00:00.000Z",
            updatedAt: "2025-03-01T00:00:00.000Z",
          },
        ],
      }),
    );
    writeFileSync(
      join(home, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          concurrent: { transport: "stdio", command: "echo", args: ["concurrent"] },
        },
      }),
    );

    const result = await installPromise;
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    const installed = readInstalled(home);
    expect(installed.plugins.map((plugin) => plugin.id).sort()).toEqual(["concurrent-plugin", "subzero"]);
    const mcp = McpJsonFileSchema.parse(JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")));
    expect(mcp.mcpServers.concurrent).toEqual({ transport: "stdio", command: "echo", args: ["concurrent"] });
    expect(mcp.mcpServers.subzero?.command).toBe("node");
  });

  it("updates symlinked mcp.json and subzero.json targets without replacing the symlinks", async () => {
    const home = makeHome();
    const dotfiles = join(home, "dotfiles");
    mkdirSync(dotfiles, { recursive: true });
    const dotfilesMcp = join(dotfiles, "mcp.json");
    const dotfilesSubzero = join(dotfiles, "subzero.json");
    writeFileSync(
      dotfilesMcp,
      JSON.stringify({
        mcpServers: {
          subzero: {
            transport: "stdio",
            command: "node",
            args: ["/old/mcp-server.js"],
            env: { SUBZERO_API_KEY: "sk-dotfiles" },
          },
        },
      }),
    );
    writeFileSync(dotfilesSubzero, JSON.stringify({ fromAgents: ["reviewer"], routeAgent: false }));
    const homeMcp = join(home, "mcp.json");
    const homeSubzero = join(home, "subzero.json");
    symlinkSync(dotfilesMcp, homeMcp);
    symlinkSync(dotfilesSubzero, homeSubzero);

    const result = await runInstall(["--route-agent"], home);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(lstatSync(homeMcp).isSymbolicLink()).toBe(true);
    expect(lstatSync(homeSubzero).isSymbolicLink()).toBe(true);
    expect(realpathSync(homeMcp)).toBe(realpathSync(dotfilesMcp));
    expect(realpathSync(homeSubzero)).toBe(realpathSync(dotfilesSubzero));

    const mcp = SubzeroMcpFileSchema.parse(JSON.parse(readFileSync(dotfilesMcp, "utf8")));
    const managedRoot = realpathSync(join(home, "plugins/managed/subzero"));
    expect(mcp.mcpServers.subzero?.env).toEqual({ SUBZERO_API_KEY: "sk-dotfiles" });
    expect(mcp.mcpServers.subzero?.args).toEqual([join(managedRoot, "dist", "mcp-server.js")]);
    const subzero = UserConfigSchema.parse(JSON.parse(readFileSync(dotfilesSubzero, "utf8")));
    expect(subzero.routeAgent).toBe(true);
    expect(subzero.fromAgents).toEqual(["reviewer"]);
  });

  it("writes through a dangling relative subzero.json symlink to the dotfiles target", async () => {
    const home = makeHome();
    const dotfiles = join(home, "dotfiles");
    const kimiHome = join(home, "kimi-home");
    mkdirSync(dotfiles, { recursive: true });
    mkdirSync(kimiHome, { recursive: true });
    symlinkSync("../dotfiles/subzero.json", join(kimiHome, "subzero.json"));

    const result = await runInstall(["--route-agent"], kimiHome);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(lstatSync(join(kimiHome, "subzero.json")).isSymbolicLink()).toBe(true);
    const subzero = UserConfigSchema.parse(JSON.parse(readFileSync(join(dotfiles, "subzero.json"), "utf8")));
    expect(subzero.routeAgent).toBe(true);
  });
});
