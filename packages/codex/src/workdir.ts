import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, parse, relative, sep } from "node:path";
import { z } from "zod";
import { isTruthyFlag } from "@subzero/core";
import { parseWorkdir, type Workdir } from "./config.js";

const PLUGIN_CACHE_SEGMENT_PATTERN = /(?:^|\/)plugins\/cache(?:\/|$)/i;
const MAX_ACTIVE_WORKDIR_BYTES = 16_384;

const ActiveWorkdirSchema = z.object({
  session_id: z.string(),
  cwd: z.string().min(1),
  updated_at: z.string(),
});

function canonicalOrUndefined(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed.length === 0 || !existsSync(trimmed)) {
    return undefined;
  }
  return realpathSync(trimmed);
}

function toPosixPath(path: string): string {
  return path.replace(/\\/g, "/");
}

function isInsideOrEqual(candidate: string, root: string): boolean {
  const insensitive = process.platform === "darwin" || process.platform === "win32";
  const rel = insensitive
    ? relative(root.toLowerCase(), candidate.toLowerCase())
    : relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function isSystemRootDir(dir: string): boolean {
  const canonical = canonicalOrUndefined(dir) ?? dir;
  const home = canonicalOrUndefined(homedir());
  const systemDirs = [parse(canonical).root, canonicalOrUndefined(tmpdir()), home];
  if (systemDirs.some((systemDir) => systemDir !== undefined && canonical === systemDir)) {
    return true;
  }
  return home !== undefined && isInsideOrEqual(home, canonical);
}

function listCanonicalSubdirs(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return [];
  }
  return readdirSync(dir)
    .map((name) => canonicalOrUndefined(join(dir, name)))
    .filter((value): value is string => value !== undefined);
}

function isCodexPluginDir(dir: string, env: NodeJS.ProcessEnv): boolean {
  const canonical = canonicalOrUndefined(dir) ?? dir;
  const codexHome =
    canonicalOrUndefined(env.CODEX_HOME) ?? canonicalOrUndefined(join(homedir(), ".codex"));
  if (codexHome === undefined) {
    return false;
  }
  const pluginsDir = join(codexHome, "plugins");
  const pluginsRoot = canonicalOrUndefined(pluginsDir) ?? pluginsDir;
  if (isInsideOrEqual(canonical, pluginsRoot)) {
    return true;
  }
  const cacheDir = join(pluginsDir, "cache");
  const cacheRoot = canonicalOrUndefined(cacheDir);
  if (cacheRoot !== undefined && isInsideOrEqual(canonical, cacheRoot)) {
    return true;
  }
  const marketplaces = listCanonicalSubdirs(cacheDir);
  const pluginDirs = marketplaces.flatMap((marketplace) => listCanonicalSubdirs(marketplace));
  return [...marketplaces, ...pluginDirs].some((root) => isInsideOrEqual(canonical, root));
}

export function isUnsafeDefaultWorkdir(dir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const canonical = canonicalOrUndefined(dir) ?? dir;
  return (
    PLUGIN_CACHE_SEGMENT_PATTERN.test(toPosixPath(canonical)) ||
    isCodexPluginDir(canonical, env) ||
    isSystemRootDir(canonical)
  );
}

function readRecordedSessionWorkdir(env: NodeJS.ProcessEnv): Workdir | undefined {
  const configuredHome = env.CODEX_HOME?.trim();
  const codexHome =
    configuredHome !== undefined && configuredHome.length > 0
      ? configuredHome
      : join(homedir(), ".codex");
  const statePath = join(codexHome, "subzero", "active-workdir.json");
  try {
    const stat = lstatSync(statePath);
    if (!stat.isFile() || stat.size > MAX_ACTIVE_WORKDIR_BYTES) {
      return undefined;
    }
    const json: unknown = JSON.parse(readFileSync(statePath, "utf8"));
    const parsed = ActiveWorkdirSchema.safeParse(json);
    if (!parsed.success || !isAbsolute(parsed.data.cwd)) {
      return undefined;
    }
    const candidate = parseWorkdir(parsed.data.cwd);
    if (isSystemRootDir(candidate) || isCodexPluginDir(candidate, env)) {
      return undefined;
    }
    return candidate;
  } catch {
    return undefined;
  }
}

function parseAllowedRoots(env: NodeJS.ProcessEnv): Workdir[] {
  const raw = env.SUBZERO_CODEX_ALLOWED_ROOTS?.trim();
  if (raw === undefined || raw.length === 0) {
    return [];
  }
  return raw
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => parseWorkdir(entry));
}

export function resolveDelegateWorkdir(options: {
  readonly requestedWorkdir?: string;
  readonly serverCwd: Workdir;
  readonly env?: NodeJS.ProcessEnv;
}): Workdir {
  const env = options.env ?? process.env;
  const { serverCwd } = options;
  const requested = options.requestedWorkdir?.trim();
  const hasRequested = requested !== undefined && requested.length > 0;

  if (hasRequested && !isAbsolute(requested)) {
    throw new Error(
      `workdir must be an absolute path (received "${requested}"). Pass the current workspace's absolute path.`,
    );
  }

  const serverUnsafe = isUnsafeDefaultWorkdir(serverCwd, env);
  const envWorkdir = env.SUBZERO_WORKDIR?.trim();
  const configuredWorkdir =
    envWorkdir !== undefined && envWorkdir.length > 0 ? parseWorkdir(envWorkdir) : undefined;
  const recordedWorkdir =
    serverUnsafe && configuredWorkdir === undefined ? readRecordedSessionWorkdir(env) : undefined;
  const fallbackWorkdir = configuredWorkdir ?? recordedWorkdir;

  if (isTruthyFlag(env.SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR)) {
    if (hasRequested) {
      return parseWorkdir(requested);
    }
    return fallbackWorkdir ?? serverCwd;
  }

  const echoesUnsafeServer =
    serverUnsafe && hasRequested && (requested === serverCwd || canonicalOrUndefined(requested) === serverCwd);
  const hasExplicitRequest = hasRequested && !echoesUnsafeServer;

  if (!hasExplicitRequest && serverUnsafe && fallbackWorkdir === undefined) {
    throw new Error(
      `Cannot determine project workdir: the MCP server launched in ${serverCwd}, which is a Codex plugin cache or non-project directory. ` +
        `Pass your workspace's absolute path in the workdir argument, approve the Subzero SessionStart hook in Codex (/hooks or --dangerously-bypass-hook-trust), or set SUBZERO_WORKDIR.`,
    );
  }

  const candidate = hasExplicitRequest ? parseWorkdir(requested) : (fallbackWorkdir ?? serverCwd);
  const explicitRoots = parseAllowedRoots(env);
  let allowedRoots: readonly Workdir[];
  if (explicitRoots.length > 0) {
    allowedRoots = explicitRoots;
  } else if (fallbackWorkdir !== undefined) {
    allowedRoots = serverUnsafe ? [fallbackWorkdir] : [serverCwd, fallbackWorkdir];
  } else if (!serverUnsafe) {
    allowedRoots = [serverCwd];
  } else {
    if (isSystemRootDir(candidate) || isCodexPluginDir(candidate, env)) {
      throw new Error(
        `Refusing to run in Codex plugin cache or non-project directory ${candidate}. ` +
          `Pass your workspace's absolute path in the workdir argument, or set SUBZERO_WORKDIR.`,
      );
    }
    allowedRoots = [candidate];
  }

  if (!allowedRoots.some((root) => isInsideOrEqual(candidate, root))) {
    throw new Error(
      `workdir "${candidate}" is outside the allowed workspace root(s): ${allowedRoots.join(", ")}. ` +
        `Codex sandbox :workspace grants write access to the entire workdir tree. ` +
        `Pass a directory inside your workspace, add roots via SUBZERO_CODEX_ALLOWED_ROOTS, or set SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1 to override.`,
    );
  }
  return candidate;
}
