import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync, type Stats } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, parse, relative, sep } from "node:path";
import { z } from "zod";
import { isTruthyFlag } from "@subzero/core";
import { parseWorkdir, type Workdir } from "./config.js";

const PLUGIN_CACHE_SEGMENT_PATTERN = /(?:^|\/)plugins\/cache(?:\/|$)/i;
const MAX_SESSION_RECORD_BYTES = 16_384;
const MAX_ANCESTOR_DEPTH = 16;
const PS_TIMEOUT_MS = 2_000;
const UNREADABLE_FS_CODES = ["ENOENT", "ENOTDIR", "EACCES", "EPERM", "ELOOP"] satisfies readonly string[];

const SessionRecordSchema = z.object({
  session_id: z.string().min(1),
  cwd: z.string().min(1),
  codex_pid: z.number().int().positive(),
  updated_at: z.string(),
});

type SessionRecord = z.infer<typeof SessionRecordSchema>;

type JsonParseResult =
  | { readonly kind: "parsed"; readonly value: unknown }
  | { readonly kind: "invalid" };

function hasErrnoCode(error: unknown, codes: readonly string[]): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    codes.includes(error.code)
  );
}

function lstatIfAccessible(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error: unknown) {
    if (hasErrnoCode(error, UNREADABLE_FS_CODES)) {
      return undefined;
    }
    throw error;
  }
}

function readTextIfAccessible(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error: unknown) {
    if (hasErrnoCode(error, UNREADABLE_FS_CODES)) {
      return undefined;
    }
    throw error;
  }
}

function isExistingDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch (error: unknown) {
    if (hasErrnoCode(error, UNREADABLE_FS_CODES)) {
      return false;
    }
    throw error;
  }
}

function parseJson(raw: string): JsonParseResult {
  try {
    return { kind: "parsed", value: JSON.parse(raw) };
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      return { kind: "invalid" };
    }
    throw error;
  }
}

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

function listSessionRecordNames(sessionsDir: string): readonly string[] {
  const stat = lstatIfAccessible(sessionsDir);
  if (stat === undefined || !stat.isDirectory()) {
    return [];
  }
  try {
    return readdirSync(sessionsDir).filter((name) => name.endsWith(".json") && !name.startsWith("."));
  } catch (error: unknown) {
    if (hasErrnoCode(error, UNREADABLE_FS_CODES)) {
      return [];
    }
    throw error;
  }
}

function readSessionRecord(filePath: string): SessionRecord | undefined {
  const stat = lstatIfAccessible(filePath);
  if (stat === undefined || !stat.isFile() || stat.size > MAX_SESSION_RECORD_BYTES) {
    return undefined;
  }
  const raw = readTextIfAccessible(filePath);
  if (raw === undefined) {
    return undefined;
  }
  const json = parseJson(raw);
  if (json.kind === "invalid") {
    return undefined;
  }
  const parsed = SessionRecordSchema.safeParse(json.value);
  return parsed.success ? parsed.data : undefined;
}

function toSafeSessionWorkdir(rawCwd: string, env: NodeJS.ProcessEnv): Workdir | undefined {
  if (!isAbsolute(rawCwd) || !isExistingDirectory(rawCwd)) {
    return undefined;
  }
  const candidate = parseWorkdir(rawCwd);
  if (isSystemRootDir(candidate) || isCodexPluginDir(candidate, env)) {
    return undefined;
  }
  return candidate;
}

function parseTimestampMs(raw: string): number {
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function queryParentPid(pid: number): number | undefined {
  const result = spawnSync("ps", ["-o", "ppid=", "-p", String(pid)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: PS_TIMEOUT_MS,
  });
  if (result.error !== undefined || result.status !== 0) {
    return undefined;
  }
  const trimmed = result.stdout.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const parent = Number(trimmed);
  return Number.isSafeInteger(parent) && parent > 0 ? parent : undefined;
}

export function collectAncestorPids(
  options: { readonly ppid?: number; readonly platform?: NodeJS.Platform } = {},
): readonly number[] {
  const parent = options.ppid ?? process.ppid;
  if (!Number.isSafeInteger(parent) || parent <= 1) {
    return [];
  }
  const ancestors: number[] = [parent];
  if ((options.platform ?? process.platform) === "win32") {
    return ancestors;
  }
  const visited = new Set<number>([process.pid, parent]);
  let current = parent;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    const next = queryParentPid(current);
    if (next === undefined || next <= 1 || visited.has(next)) {
      break;
    }
    visited.add(next);
    ancestors.push(next);
    current = next;
  }
  return ancestors;
}

export function resolveSessionWorkdir(options: {
  readonly env: NodeJS.ProcessEnv;
  readonly ancestorPids: readonly number[];
}): Workdir | undefined {
  const depthByPid = new Map<number, number>();
  for (const [depth, pid] of options.ancestorPids.entries()) {
    if (!depthByPid.has(pid)) {
      depthByPid.set(pid, depth);
    }
  }
  if (depthByPid.size === 0) {
    return undefined;
  }
  const configuredHome = options.env.CODEX_HOME?.trim();
  const codexHome =
    configuredHome !== undefined && configuredHome.length > 0
      ? configuredHome
      : join(homedir(), ".codex");
  const sessionsDir = join(codexHome, "subzero", "sessions");
  const matches: { readonly workdir: Workdir; readonly updatedAtMs: number; readonly depth: number }[] = [];
  for (const name of listSessionRecordNames(sessionsDir)) {
    const record = readSessionRecord(join(sessionsDir, name));
    if (record === undefined) {
      continue;
    }
    const depth = depthByPid.get(record.codex_pid);
    if (depth === undefined) {
      continue;
    }
    const workdir = toSafeSessionWorkdir(record.cwd, options.env);
    if (workdir !== undefined) {
      matches.push({ workdir, updatedAtMs: parseTimestampMs(record.updated_at), depth });
    }
  }
  matches.sort((left, right) => left.depth - right.depth || right.updatedAtMs - left.updatedAtMs);
  return matches[0]?.workdir;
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
  readonly ancestorPids?: readonly number[];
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
    serverUnsafe && configuredWorkdir === undefined
      ? resolveSessionWorkdir({ env, ancestorPids: options.ancestorPids ?? collectAncestorPids() })
      : undefined;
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
