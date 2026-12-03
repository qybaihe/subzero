import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { SessionId } from "@deepseek-ai/dsh-session";
import type { CollectedOutput, DshEnvironment, ShellRunResult } from "@deepseek-ai/dsh-shell";
import type { BashRequest, BashResult, TimeoutSeconds } from "@subzero/core";
import { z } from "zod";

const ProfileContextSchema = z.object({
  name: z.string().min(1),
  dir: z.string().min(1),
  installAnchor: z.string().min(1),
});

function resolveDshHome(): string {
  const fromEnv = process.env.DSH_HOME;
  return resolve(fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : join(homedir(), ".dsh"));
}

function isSeaBinary(): boolean {
  return process.getBuiltinModule("node:sea")?.isSea() === true;
}

export function collectSubzeroDshEnv(ctx: Context, childSessionId: SessionId): DshEnvironment {
  const env: Record<`DSH_${string}`, string> = {
    DSH_HOME: resolveDshHome(),
    DSH_SHELL: "1",
    DSH_SESSION_ID: childSessionId,
  };
  if (!isSeaBinary()) {
    env.DSH_NODE_EXECUTABLE = process.execPath;
  }
  const profile = ProfileContextSchema.safeParse(ctx.get("profileContext"));
  if (profile.success) {
    env.DSH_PROFILE = profile.data.name;
    env.DSH_PROFILE_DIR = profile.data.dir;
    env.DSH_INSTALL_DIR = dirname(profile.data.installAnchor);
  }
  return env;
}

function streamText(output: CollectedOutput): string {
  return output.truncated
    ? `${output.text}\n[output truncated; full output: ${output.spillPath ?? "(unavailable)"}]`
    : output.text;
}

export function shellRunResultToBashResult(
  result: ShellRunResult,
  timeoutS: TimeoutSeconds,
  signal: AbortSignal,
): BashResult {
  const out = streamText(result.stdout);
  const err = streamText(result.stderr);
  let output = out;
  if (err.length > 0) {
    if (output.length > 0 && !output.endsWith("\n")) {
      output += "\n";
    }
    output += `[stderr]\n${err}`;
  }
  if (result.sandbox?.denied) {
    if (output.length > 0 && !output.endsWith("\n")) {
      output += "\n";
    }
    output += `[sandbox: file access denied under ${result.sandbox.mode} mode]`;
  }
  if (result.timedOut) {
    return { type: "timed_out", output, timeoutS };
  }
  if (result.aborted || signal.aborted) {
    return { type: "aborted", output };
  }
  return { type: "exited", output, exitCode: result.exitCode ?? 1 };
}

export type BashExecutor = (request: BashRequest) => Promise<BashResult>;

export function createBashExecutor(
  ctx: Context,
  parent: Agent,
  childSessionId: SessionId,
  workdir: string,
): BashExecutor {
  const dshEnv = collectSubzeroDshEnv(ctx, childSessionId);
  return async ({ command, timeoutS, signal }: BashRequest): Promise<BashResult> => {
    if (signal.aborted) {
      return { type: "aborted", output: "" };
    }
    const sandboxPolicy = ctx.get("sandboxPolicy")?.resolve({ session: parent.session });
    const spec = ctx.shell.resolve({
      command,
      workdir,
      timeoutMs: timeoutS * 1000,
      onExpiry: "kill",
      signal,
      dshEnv,
      ...(sandboxPolicy === undefined ? {} : { sandboxPolicy }),
    });
    try {
      const execution = await ctx.shell.execute(spec);
      const result = await execution.result();
      return shellRunResultToBashResult(result, timeoutS, signal);
    } catch (error) {
      if (signal.aborted) {
        return { type: "aborted", output: "" };
      }
      throw error;
    }
  };
}
