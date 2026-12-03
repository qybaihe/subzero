import type { Context } from "@deepseek-ai/cordis";
import { Config } from "./config.js";
import type { DshPluginOptions } from "./config.js";
import { SubzeroSubagentProvider } from "./provider.js";

export const name = "subzero";
export const inject = ["subagents", "llm", "shell"];

export function apply(ctx: Context, options: DshPluginOptions = {}): void {
  const config = Config.parse(options);
  ctx.effect(
    () => ctx.subagents.registerProvider(new SubzeroSubagentProvider(ctx, config)),
    "subzero.registerProvider()",
  );
}

export * from "./config.js";
export * from "./ids.js";
export * from "./messages.js";
export * from "./provider.js";
export * from "./route.js";
export * from "./settlement.js";
export * from "./shell.js";
export * from "./stream.js";
