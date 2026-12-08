import { execFile } from "node:child_process";
import { cpSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  McpStdioClient,
  ensureServerBuilt,
  findCodexBinary,
  makeTempDir,
  packageRoot,
  removeTempDir,
} from "./helpers.js";

const execFileAsync = promisify(execFile);
const codexBin = findCodexBinary();
const describeWithCodex = codexBin !== undefined && process.platform !== "win32" ? describe : describe.skip;

describeWithCodex("Codex plugin registration", () => {
  const tempDirs: string[] = [];

  beforeAll(() => {
    ensureServerBuilt();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  it("registers via marketplace add + plugin add and exposes subzero in mcp list --json", async () => {
    const root = makeTempDir("subzero-plugin-install-");
    tempDirs.push(root);
    const marketplaceDir = join(root, "marketplace");
    const pluginDir = join(marketplaceDir, "plugins", "subzero");
    const codexHome = join(root, "codex-home");
    mkdirSync(join(marketplaceDir, ".agents", "plugins"), { recursive: true });
    mkdirSync(pluginDir, { recursive: true });
    mkdirSync(codexHome, { recursive: true });

    for (const entry of [".codex-plugin", ".mcp.json", "hooks", "skills", "dist"]) {
      cpSync(join(packageRoot, entry), join(pluginDir, entry), { recursive: true });
    }
    writeFileSync(
      join(marketplaceDir, ".agents", "plugins", "marketplace.json"),
      JSON.stringify({
        name: "subzero-local",
        interface: { displayName: "Subzero Local" },
        plugins: [
          {
            name: "subzero",
            source: { source: "local", path: "./plugins/subzero" },
            category: "Developer Tools",
          },
        ],
      }),
    );

    const env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: process.env.HOME ?? root,
      CODEX_HOME: codexHome,
    };
    const bin = codexBin ?? "codex";

    const marketplace = await execFileAsync(bin, ["plugin", "marketplace", "add", marketplaceDir, "--json"], { env });
    expect(z.object({ marketplaceName: z.literal("subzero-local") }).parse(JSON.parse(marketplace.stdout))).toBeTruthy();

    const installed = z
      .object({
        pluginId: z.literal("subzero@subzero-local"),
        version: z.literal("0.2.0"),
        installedPath: z.string(),
      })
      .parse(JSON.parse((await execFileAsync(bin, ["plugin", "add", "subzero@subzero-local", "--json"], { env })).stdout));

    const listed = z
      .array(
        z.object({
          name: z.string(),
          enabled: z.boolean(),
          startup_timeout_sec: z.number(),
          tool_timeout_sec: z.number(),
          transport: z.object({
            type: z.literal("stdio"),
            command: z.string(),
            args: z.array(z.string()),
            cwd: z.string(),
          }),
        }),
      )
      .parse(JSON.parse((await execFileAsync(bin, ["mcp", "list", "--json"], { env })).stdout));

    const subzero = listed.find((entry) => entry.name === "subzero");
    expect(subzero).toBeDefined();
    expect(subzero?.enabled).toBe(true);
    expect(subzero?.transport.command).toBe("node");
    expect(subzero?.transport.args).toEqual(["./dist/mcp-server.js"]);
    expect(subzero?.startup_timeout_sec).toBe(10);
    expect(subzero?.tool_timeout_sec).toBe(3600);
    expect(realpathSync(subzero?.transport.cwd ?? "")).toBe(realpathSync(installed.installedPath));

    const standalone = new McpStdioClient({
      cwd: subzero?.transport.cwd ?? installed.installedPath,
      entry: join(installed.installedPath, "dist", "mcp-server.js"),
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: root },
    });
    try {
      const init = await standalone.initialize();
      expect(init).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "subzero" } });
      const tools = await standalone.request("tools/list");
      expect(JSON.stringify(tools)).toContain('"name":"delegate"');
    } finally {
      await standalone.close();
    }
  }, 30_000);
});
