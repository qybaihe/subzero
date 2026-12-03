#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DELEGATION_TOOLS = new Set(["Agent", "AgentSwarm"]);
const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off"]);
const DEFAULT_TARGET_AGENT = "freehand";
const DEFAULT_FROM_AGENTS = ["coder"];
const MAX_STDIN_BYTES = 1_048_576;
const REROUTE_REASON =
  "Subzero routed this delegation to the minimal FreeHand loop. Call mcp__subzero__delegate with { task: <complete self-contained task prompt>, workdir: <current workspace path> } instead of Agent/AgentSwarm.";

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value) {
  return typeof value === "string" ? value : undefined;
}

function optionalStringArray(value) {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
    return undefined;
  }
  return value;
}

function parseBooleanFlag(raw) {
  if (typeof raw !== "string") {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (TRUTHY.has(normalized)) {
    return true;
  }
  if (FALSY.has(normalized)) {
    return false;
  }
  return undefined;
}

function isErrnoWithCode(error, code) {
  return error instanceof Error && "code" in error && error.code === code;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function warn(message) {
  process.stderr.write(`subzero-kimi hook: ${message}\n`);
}

function readUserConfig(env) {
  const home = optionalString(env.KIMI_CODE_HOME) ?? join(homedir(), ".kimi-code");
  const configPath = join(home, "subzero.json");
  let raw;
  try {
    raw = readFileSync(configPath, "utf8");
  } catch (error) {
    if (isErrnoWithCode(error, "ENOENT")) {
      return undefined;
    }
    warn(`unable to read ${configPath}: ${errorMessage(error)}`);
    return undefined;
  }
  let decoded;
  try {
    decoded = JSON.parse(raw);
  } catch (error) {
    warn(`ignoring malformed JSON in ${configPath}: ${errorMessage(error)}`);
    return undefined;
  }
  if (!isRecord(decoded)) {
    warn(`ignoring non-object config in ${configPath}`);
    return undefined;
  }
  const targetAgent = optionalString(decoded.targetAgent)?.trim();
  return {
    routeAgent: typeof decoded.routeAgent === "boolean" ? decoded.routeAgent : undefined,
    targetAgent: targetAgent && targetAgent.length > 0 ? targetAgent : undefined,
    fromAgents: optionalStringArray(decoded.fromAgents),
    allowedModels: optionalStringArray(decoded.allowedModels),
    deniedModels: optionalStringArray(decoded.deniedModels),
  };
}

function resolveSettings(env) {
  const fileConfig = readUserConfig(env);
  const envFlag = parseBooleanFlag(env.SUBZERO_KIMI_ROUTE_AGENT);
  const enabled = envFlag ?? fileConfig?.routeAgent ?? false;
  const targetAgent = fileConfig?.targetAgent ?? DEFAULT_TARGET_AGENT;
  const fromAgents = fileConfig?.fromAgents ?? DEFAULT_FROM_AGENTS;
  return {
    enabled,
    targetAgent,
    fromAgents,
    allowedModels: fileConfig?.allowedModels,
    deniedModels: fileConfig?.deniedModels,
  };
}

function normalizeModelId(model) {
  const trimmed = model.trim().toLowerCase();
  const separator = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf(":"));
  return separator >= 0 ? trimmed.slice(separator + 1) : trimmed;
}

function matchesModel(model, pattern) {
  const id = normalizeModelId(model);
  const prefix = normalizeModelId(pattern);
  return prefix.length > 0 && (id === prefix || id.startsWith(`${prefix}-`) || id.startsWith(`${prefix}.`));
}

function isModelAllowed(model, settings) {
  if (typeof model !== "string" || model.trim().length === 0) {
    return true;
  }
  if (settings.deniedModels?.some((pattern) => matchesModel(model, pattern))) {
    return false;
  }
  if (settings.allowedModels !== undefined) {
    return settings.allowedModels.some((pattern) => matchesModel(model, pattern));
  }
  return true;
}

function shouldReroute(toolName, toolInput, settings) {
  if (!settings.enabled || !isRecord(toolInput)) {
    return false;
  }
  const currentType = optionalString(toolInput.subagent_type);
  if (currentType === settings.targetAgent) {
    return false;
  }
  if (currentType !== undefined && currentType.trim().length > 0 && !settings.fromAgents.includes(currentType)) {
    return false;
  }
  if (!isModelAllowed(toolInput.model, settings)) {
    return false;
  }
  if (toolName === "Agent") {
    const resume = optionalString(toolInput.resume);
    return resume === undefined || resume.trim().length === 0;
  }
  if (toolName === "AgentSwarm") {
    return Array.isArray(toolInput.items) && toolInput.items.length > 0;
  }
  return false;
}

function parsePayload(raw) {
  if (raw.trim().length === 0) {
    return undefined;
  }
  let decoded;
  try {
    decoded = JSON.parse(raw);
  } catch (error) {
    warn(`ignoring malformed stdin JSON: ${errorMessage(error)}`);
    return undefined;
  }
  if (!isRecord(decoded)) {
    return undefined;
  }
  const toolName = optionalString(decoded.tool_name);
  if (toolName === undefined || !DELEGATION_TOOLS.has(toolName)) {
    return undefined;
  }
  if (decoded.hook_event_name !== undefined && decoded.hook_event_name !== "PreToolUse") {
    return undefined;
  }
  return { toolName, toolInput: decoded.tool_input };
}

export function evaluateHook(raw, env = process.env) {
  const payload = parsePayload(raw);
  if (payload === undefined) {
    return undefined;
  }
  const settings = resolveSettings(env);
  if (!shouldReroute(payload.toolName, payload.toolInput, settings)) {
    return undefined;
  }
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: REROUTE_REASON,
    },
  };
}

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    let truncated = false;
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      if (data.length < MAX_STDIN_BYTES) {
        data += chunk;
      } else {
        truncated = true;
      }
    });
    process.stdin.on("end", () => {
      if (truncated) {
        warn(`stdin payload exceeded ${MAX_STDIN_BYTES} bytes`);
      }
      resolve(data);
    });
    process.stdin.on("error", (error) => {
      warn(`failed to read stdin: ${errorMessage(error)}`);
      resolve("");
    });
  });
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  const raw = await readStdin();
  try {
    const result = evaluateHook(raw, process.env);
    if (result !== undefined) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch (error) {
    warn(`hook evaluation failed: ${errorMessage(error)}`);
    process.exitCode = 0;
  }
}
