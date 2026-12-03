#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, readlink, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGIN_ID = "subzero";
const LOCK_FILE = `.${PLUGIN_ID}-install.lock`;
const LOCK_RETRY_MS = 50;
const LOCK_TIMEOUT_MS = 30000;
const INCOMPLETE_LOCK_GRACE_MS = 5000;
const COPY_ENTRIES = [
  "kimi.plugin.json",
  "mcp.json",
  "package.json",
  "README.md",
  "agents",
  "skills",
  "hooks",
  "dist",
];
const USAGE = `Usage: node scripts/install.mjs [options]

Options:
  --home <dir>    Kimi Code home directory (defaults to $KIMI_CODE_HOME or ~/.kimi-code)
  --route-agent   Enable Agent/AgentSwarm rerouting in <home>/subzero.json
  --no-mcp        Do not register the canonical subzero server in <home>/mcp.json
  -h, --help      Show this help
`;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrnoWithCode(error, code) {
  return error instanceof Error && "code" in error && error.code === code;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function parseArgs(argv) {
  const options = {
    home: undefined,
    routeAgent: false,
    registerMcp: true,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--home") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("--home requires a directory path");
      }
      options.home = value;
      i += 1;
    } else if (arg === "--route-agent") {
      options.routeAgent = true;
    } else if (arg === "--no-mcp") {
      options.registerMcp = false;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

async function readJsonFile(path, fallback) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (isErrnoWithCode(error, "ENOENT")) {
      return fallback;
    }
    throw new Error(`Unable to read ${path}: ${errorMessage(error)}`, { cause: error });
  }
  if (raw.trim().length === 0) {
    return fallback;
  }
  let decoded;
  try {
    decoded = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${errorMessage(error)}`, { cause: error });
  }
  if (!isRecord(decoded)) {
    throw new Error(`Expected a JSON object in ${path}`);
  }
  return decoded;
}

async function resolveWriteTarget(path) {
  let stats;
  try {
    stats = await lstat(path);
  } catch (error) {
    if (isErrnoWithCode(error, "ENOENT")) {
      return path;
    }
    throw error;
  }
  if (!stats.isSymbolicLink()) {
    return path;
  }
  const targetPath = resolve(await realpath(dirname(path)), await readlink(path));
  try {
    return await realpath(targetPath);
  } catch (error) {
    if (!isErrnoWithCode(error, "ENOENT")) {
      throw error;
    }
    return targetPath;
  }
}

async function writeJsonAtomic(path, value) {
  const targetPath = await resolveWriteTarget(path);
  await mkdir(dirname(targetPath), { recursive: true });
  const tempPath = join(dirname(targetPath), `.${PLUGIN_ID}-${process.pid}-${randomUUID()}.tmp`);
  try {
    await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await rename(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isErrnoWithCode(error, "EPERM");
  }
}

function unlinkIfExists(path) {
  try {
    unlinkSync(path);
  } catch (error) {
    if (!isErrnoWithCode(error, "ENOENT")) {
      throw error;
    }
  }
}

function isStaleLock(lockPath) {
  let raw;
  try {
    raw = readFileSync(lockPath, "utf8").trim();
  } catch (error) {
    if (isErrnoWithCode(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
  const pid = Number(raw);
  if (Number.isInteger(pid) && pid > 0) {
    return !isProcessAlive(pid);
  }
  try {
    return Date.now() - statSync(lockPath).mtimeMs >= INCOMPLETE_LOCK_GRACE_MS;
  } catch (error) {
    if (isErrnoWithCode(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

async function acquireInstallLock(lockPath) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    let fd;
    try {
      fd = openSync(lockPath, "wx");
    } catch (error) {
      if (!isErrnoWithCode(error, "EEXIST")) {
        throw error;
      }
      if (isStaleLock(lockPath)) {
        unlinkIfExists(lockPath);
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for Subzero install lock at ${lockPath}`);
      }
      await delay(LOCK_RETRY_MS);
      continue;
    }
    try {
      writeFileSync(fd, `${process.pid}\n`, "utf8");
    } catch (error) {
      closeSync(fd);
      unlinkSync(lockPath);
      throw error;
    }
    closeSync(fd);
    return;
  }
}

function releaseInstallLock(lockPath) {
  unlinkIfExists(lockPath);
}

function loadInstalledState(raw) {
  if (raw.plugins !== undefined && !Array.isArray(raw.plugins)) {
    throw new Error("installed.json has a non-array plugins field");
  }
  const plugins = raw.plugins ?? [];
  if (!plugins.every((entry) => isRecord(entry) && typeof entry.id === "string")) {
    throw new Error("installed.json contains an invalid plugin record");
  }
  return { ...raw, version: 1, plugins };
}

function loadMcpState(raw) {
  if (raw.mcpServers !== undefined && !isRecord(raw.mcpServers)) {
    throw new Error("mcp.json has a non-object mcpServers field");
  }
  return { ...raw, mcpServers: { ...(raw.mcpServers ?? {}) } };
}

function buildMcpServerRecord({ existing, managedRoot }) {
  const isStdio =
    isRecord(existing) &&
    (existing.transport === "stdio" ||
      (existing.transport === undefined && typeof existing.command === "string" && existing.url === undefined));
  const base = isStdio ? existing : {};
  return {
    ...base,
    transport: "stdio",
    command: "node",
    args: [join(managedRoot, "dist", "mcp-server.js")],
    deferred: base.deferred ?? false,
    startupTimeoutMs: base.startupTimeoutMs ?? 30000,
    toolTimeoutMs: base.toolTimeoutMs ?? 3600000,
  };
}

function buildInstalledRecord({ manifest, managedRoot, sourceRoot, existing, disablePluginMcp }) {
  const now = new Date().toISOString();
  const previousCapabilities = isRecord(existing?.capabilities) ? existing.capabilities : {};
  const previousMcpCapabilities = isRecord(previousCapabilities.mcpServers)
    ? previousCapabilities.mcpServers
    : {};
  const mcpCapabilities = { ...previousMcpCapabilities };
  if (disablePluginMcp) {
    mcpCapabilities.subzero = { enabled: false };
  } else {
    delete mcpCapabilities.subzero;
  }
  return {
    ...existing,
    id: PLUGIN_ID,
    root: managedRoot,
    source: "local-path",
    origin: existing?.origin === "marketplace" ? "marketplace" : "custom",
    enabled: existing?.enabled ?? true,
    state: "ok",
    installedAt: typeof existing?.installedAt === "string" ? existing.installedAt : now,
    updatedAt: now,
    originalSource: sourceRoot,
    capabilities: {
      ...previousCapabilities,
      mcpServers: mcpCapabilities,
    },
    manifest,
  };
}

async function publishManagedCopy({ sourceRoot, managedDir }) {
  await mkdir(managedDir, { recursive: true });
  const managedRoot = join(managedDir, PLUGIN_ID);
  const stagingRoot = await mkdtemp(join(managedDir, `${PLUGIN_ID}-staging-`));
  const previousRoot = `${stagingRoot}-previous`;
  let movedPrevious = false;
  let published = false;
  let restored = false;
  try {
    for (const entry of COPY_ENTRIES) {
      await cp(join(sourceRoot, entry), join(stagingRoot, entry), { recursive: true });
    }
    try {
      await rename(managedRoot, previousRoot);
      movedPrevious = true;
    } catch (error) {
      if (!isErrnoWithCode(error, "ENOENT")) {
        throw error;
      }
    }
    await rename(stagingRoot, managedRoot);
    published = true;
    return await realpath(managedRoot);
  } catch (error) {
    if (published) {
      await rm(managedRoot, { recursive: true, force: true }).catch(() => {});
    }
    if (movedPrevious) {
      restored = await rename(previousRoot, managedRoot).then(
        () => true,
        () => false,
      );
    }
    throw error;
  } finally {
    await rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
    if (movedPrevious && (published || restored)) {
      await rm(previousRoot, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function installPlugin({ home, routeAgent = false, registerMcp = true } = {}) {
  const sourceRoot = await realpath(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
  const kimiHome = resolve(home ?? process.env.KIMI_CODE_HOME ?? join(homedir(), ".kimi-code"));
  const bundledServer = join(sourceRoot, "dist", "mcp-server.js");
  try {
    await readFile(bundledServer, "utf8");
  } catch (error) {
    throw new Error(`Missing built MCP server at ${bundledServer}. Run "pnpm -C packages/kimi build" first.`, {
      cause: error,
    });
  }

  const manifestPath = join(sourceRoot, "kimi.plugin.json");
  const manifest = await readJsonFile(manifestPath, undefined);
  if (manifest === undefined || typeof manifest.name !== "string") {
    throw new Error(`Invalid plugin manifest at ${manifestPath}`);
  }

  const pluginsDir = join(kimiHome, "plugins");
  const installedPath = join(pluginsDir, "installed.json");
  const mcpPath = join(kimiHome, "mcp.json");
  const subzeroConfigPath = join(kimiHome, "subzero.json");
  const lockPath = join(pluginsDir, LOCK_FILE);

  await acquireInstallLock(lockPath);
  try {
    const managedRoot = await publishManagedCopy({
      sourceRoot,
      managedDir: join(pluginsDir, "managed"),
    });

    const installedState = loadInstalledState(await readJsonFile(installedPath, { version: 1, plugins: [] }));
    const mcpState = registerMcp ? loadMcpState(await readJsonFile(mcpPath, {})) : undefined;
    const subzeroConfig = routeAgent ? await readJsonFile(subzeroConfigPath, {}) : undefined;

    const existing = installedState.plugins.find((entry) => entry.id === PLUGIN_ID);
    const record = buildInstalledRecord({
      manifest,
      managedRoot,
      sourceRoot,
      existing,
      disablePluginMcp: registerMcp,
    });
    const otherPlugins = installedState.plugins.filter((entry) => entry.id !== PLUGIN_ID);
    await writeJsonAtomic(installedPath, {
      ...installedState,
      version: 1,
      plugins: [...otherPlugins, record],
    });

    if (mcpState !== undefined) {
      await writeJsonAtomic(mcpPath, {
        ...mcpState,
        mcpServers: {
          ...mcpState.mcpServers,
          subzero: buildMcpServerRecord({
            existing: mcpState.mcpServers.subzero,
            managedRoot,
          }),
        },
      });
    }

    if (subzeroConfig !== undefined) {
      await writeJsonAtomic(subzeroConfigPath, { ...subzeroConfig, routeAgent: true });
    }

    return { kimiHome, managedRoot, installedPath, mcpPath: registerMcp ? mcpPath : undefined };
  } finally {
    releaseInstallLock(lockPath);
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(USAGE);
    } else {
      const result = await installPlugin(options);
      process.stdout.write(
        [
          `Installed ${PLUGIN_ID} into ${result.managedRoot}`,
          `Updated ${result.installedPath}`,
          ...(result.mcpPath === undefined ? [] : [`Registered mcp__subzero__delegate in ${result.mcpPath}`]),
          ...(options.routeAgent ? ["Enabled Agent/AgentSwarm rerouting (subzero.json routeAgent=true)"] : []),
          "Restart Kimi Code or run /reload to load the plugin.",
          "",
        ].join("\n"),
      );
    }
  } catch (error) {
    process.stderr.write(`subzero-kimi install failed: ${errorMessage(error)}\n`);
    process.exitCode = 1;
  }
}
