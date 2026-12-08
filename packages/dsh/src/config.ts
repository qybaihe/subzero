import { isTimeoutSeconds } from "@subzero/core";
import type { SubzeroConfig } from "@subzero/core";
import { z } from "zod";

export const Config = z.object({
  providerName: z.string().min(1).default("subzero"),
  fallbackProvider: z.string().min(1).default("spawn"),
  defaultTimeoutS: z
    .number()
    .int()
    .min(1)
    .max(86400)
    .refine(isTimeoutSeconds, "defaultTimeoutS must be an integer between 1 and 86400 seconds")
    .optional(),
  maxDurationS: z
    .number()
    .int()
    .min(1)
    .max(86400)
    .refine(isTimeoutSeconds, "maxDurationS must be an integer between 1 and 86400 seconds")
    .optional(),
  maxTurns: z.number().int().min(1).max(100_000).optional(),
  maxCostUsd: z.number().positive().optional(),
  maxToolOutputChars: z.number().int().min(1).max(10_000_000).optional(),
  meter: z.boolean().default(true),
  prices: z
    .object({
      input: z.number().nonnegative(),
      cachedInput: z.number().nonnegative(),
      cacheWrite: z.number().nonnegative().optional(),
      output: z.number().nonnegative(),
    })
    .optional(),
  policy: z
    .discriminatedUnion("mode", [
      z.object({ mode: z.literal("always") }),
      z.object({ mode: z.literal("never") }),
      z.object({
        mode: z.literal("auto"),
        allowedModels: z.array(z.string().min(1)).optional(),
        deniedModels: z.array(z.string().min(1)).optional(),
      }),
    ])
    .optional(),
});

export type DshPluginConfig = z.infer<typeof Config>;
export type DshPluginOptions = z.input<typeof Config>;

export const DEFAULT_CONFIG: DshPluginConfig = Config.parse({});

export function toSubzeroConfig(config: DshPluginConfig, workdir: string, sessionDir: string): SubzeroConfig {
  return {
    workdir,
    sessionDir,
    meter: config.meter,
    ...(config.defaultTimeoutS === undefined ? {} : { defaultTimeoutS: config.defaultTimeoutS }),
    ...(config.maxDurationS === undefined ? {} : { maxDurationS: config.maxDurationS }),
    ...(config.maxTurns === undefined ? {} : { maxTurns: config.maxTurns }),
    ...(config.maxCostUsd === undefined ? {} : { maxCostUsd: config.maxCostUsd }),
    ...(config.maxToolOutputChars === undefined ? {} : { maxToolOutputChars: config.maxToolOutputChars }),
    ...(config.prices === undefined ? {} : { prices: config.prices }),
    ...(config.policy === undefined ? {} : { policy: config.policy }),
  };
}
