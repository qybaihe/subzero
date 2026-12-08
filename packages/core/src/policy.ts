import type { ModelRoute, PolicyDecision, SubzeroPolicy } from "./types.js";

export type ModelCapabilityTier = "frontier" | "lower";

export interface ModelTierRule {
  readonly tier: ModelCapabilityTier;
  readonly prefixes: readonly string[];
}

export const MODEL_CAPABILITY_TIERS: readonly ModelTierRule[] = [
  {
    tier: "frontier",
    prefixes: [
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
    ],
  },
  {
    tier: "lower",
    prefixes: [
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
    ],
  },
];

const BOUNDARY_CHARS = new Set(["-", ".", ":", "_"]);

function normalizeModelId(model: string): string {
  const trimmed = model.trim().toLowerCase();
  const separator = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf(":"));
  return separator >= 0 ? trimmed.slice(separator + 1) : trimmed;
}

export function matchesModelPattern(model: string, pattern: string): boolean {
  const id = normalizeModelId(model);
  const prefix = normalizeModelId(pattern);
  if (prefix.length === 0) {
    return false;
  }
  return id === prefix || (id.startsWith(prefix) && BOUNDARY_CHARS.has(id.charAt(prefix.length)));
}

export function matchModelTier(model: string): ModelCapabilityTier | undefined {
  let best: { readonly tier: ModelCapabilityTier; readonly length: number } | undefined;
  for (const rule of MODEL_CAPABILITY_TIERS) {
    for (const prefix of rule.prefixes) {
      if (matchesModelPattern(model, prefix) && (best === undefined || prefix.length > best.length)) {
        best = { tier: rule.tier, length: prefix.length };
      }
    }
  }
  return best?.tier;
}

export function decidePolicy(route: ModelRoute, policy?: SubzeroPolicy): PolicyDecision {
  const active: SubzeroPolicy = policy ?? { mode: "auto" };
  switch (active.mode) {
    case "always":
      return { use: true, reason: "policy_always" };
    case "never":
      return { use: false, reason: "policy_never" };
    case "auto": {
      if (active.deniedModels?.some((pattern) => matchesModelPattern(route.model, pattern))) {
        return { use: false, reason: "denied_model" };
      }
      if (active.allowedModels?.some((pattern) => matchesModelPattern(route.model, pattern))) {
        return { use: true, reason: "allowed_model" };
      }
      const tier = matchModelTier(route.model);
      if (tier === "frontier") {
        return { use: true, reason: "frontier_model" };
      }
      if (tier === "lower") {
        return { use: false, reason: "lower_tier_model" };
      }
      return { use: true, reason: "unknown_model_default" };
    }
    default: {
      const _exhaustive: never = active;
      return _exhaustive;
    }
  }
}
