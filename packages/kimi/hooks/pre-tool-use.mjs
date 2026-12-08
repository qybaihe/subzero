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

const FRONTIER_PREFIXES = [
  "gpt-6.2-astra",
  "gpt-6.1-astra",
  "gpt-6-astra",
  "gpt-6-pro",
  "gpt-5.6-pro",
  "gpt-5-pro",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-opus-4-8",
  "claude-opus-4-7",
  "claude-opus-4-6",
  "claude-opus-4-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-fable-5",
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-argon",
  "gemini-3-pro",
  "gemini-2.5-pro",
  "deepseek-v4-pro",
  "deepseek-reasoner",
  "deepseek-r1",
  "kimi-k3.1-pro",
  "kimi-k3",
  "coding-model-pro",
  "coding-model-1207",
  "kimi-k2.5",
];

const LOWER_PREFIXES = [
  "gpt-6.2-sol",
  "gpt-6.1-sol",
  "gpt-6-sol",
  "gpt-5.6-sol",
  "gpt-6.1-terra",
  "gpt-5.6-terra",
  "gpt-6-luna",
  "gpt-5.6-luna",
  "gpt-6-mini",
  "gpt-5-mini",
  "gpt-5-nano",
  "claude-sonnet-5-5",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
  "claude-sonnet-4-5",
  "claude-haiku-5-5",
  "claude-haiku-4-5",
  "gemini-4-hydrogen",
  "gemini-4-flash",
  "gemini-2.5-flash",
  "deepseek-v4.1-flash",
  "deepseek-v4-flash",
  "deepseek-v4-lite",
  "deepseek-chat",
  "deepseek-v3",
  "kimi-k2.7-code",
  "kimi-k2-code",
  "kimi-k2",
];

const MODEL_CAPABILITY_TIERS = [
  { tier: "frontier", prefixes: FRONTIER_PREFIXES },
  { tier: "lower", prefixes: LOWER_PREFIXES },
];

const BOUNDARY_CHARS = new Set(["-", ".", ":", "_"]);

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
  const policyRaw = optionalString(decoded.policy)?.trim().toLowerCase();
  const policy =
    policyRaw === "always" || policyRaw === "never" || policyRaw === "auto" ? policyRaw : undefined;
  return {
    routeAgent: typeof decoded.routeAgent === "boolean" ? decoded.routeAgent : undefined,
    targetAgent: targetAgent && targetAgent.length > 0 ? targetAgent : undefined,
    fromAgents: optionalStringArray(decoded.fromAgents),
    policy,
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
  const envPolicy = optionalString(env.SUBZERO_POLICY)?.trim().toLowerCase();
  const policy =
    envPolicy === "always" || envPolicy === "never" || envPolicy === "auto"
      ? envPolicy
      : (fileConfig?.policy ?? "auto");
  return {
    enabled,
    targetAgent,
    fromAgents,
    policy,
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
  if (prefix.length === 0) {
    return false;
  }
  return id === prefix || (id.startsWith(prefix) && BOUNDARY_CHARS.has(id.charAt(prefix.length)));
}

function matchModelTier(model) {
  let best;
  for (const rule of MODEL_CAPABILITY_TIERS) {
    for (const prefix of rule.prefixes) {
      if (matchesModel(model, prefix) && (best === undefined || prefix.length > best.length)) {
        best = { tier: rule.tier, length: prefix.length };
      }
    }
  }
  return best?.tier;
}

function isModelAllowed(model, settings) {
  if (typeof model !== "string" || model.trim().length === 0) {
    return true;
  }
  if (settings.deniedModels?.some((pattern) => matchesModel(model, pattern))) {
    return false;
  }
  if (settings.allowedModels?.some((pattern) => matchesModel(model, pattern))) {
    return true;
  }
  if (settings.policy === "always") {
    return true;
  }
  if (settings.policy === "never" || settings.allowedModels !== undefined) {
    return false;
  }
  if (matchModelTier(model) === "lower") {
    return false;
  }
  return true;
}

function shouldReroute(toolName, toolInput, settings) {
  if (!settings.enabled || settings.policy === "never" || !isRecord(toolInput)) {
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
