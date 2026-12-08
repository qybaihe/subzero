import type { BashToolSchema } from "./types.js";

export const TRANSCRIPT_PATH_PLACEHOLDER = "{transcript_path}";

export const SUBZERO_SYSTEM_PROMPT = `You are a coding subagent inside a minimal harness: one loop sends this conversation to you, runs the bash commands you call, and appends their results. Nothing else is decided for you. There is no interactive user to answer questions or approve steps. How you approach the task and manage your context is yours to decide; complete it as efficiently and accurately as possible.

Your only tool is bash(command, timeout_s, description). It returns combined stdout and stderr with the exit code. timeout_s is in seconds (1 to 86400, default 120). For long-running jobs, start them detached and log to a file (nohup CMD > LOG 2>&1 &), then read the log later.

Your editable context is stored at {transcript_path}, with a how_to_edit schema guide. You can shorten, remove, or reorganize items to keep context focused; valid edits apply on the next call, and current-turn results are preserved. To view an image, add an image content part to {transcript_path}.

After each turn, the harness appends one line with the turn number, context size, tokens and cost so far, and elapsed time. When the task is done, verify any requested files on disk are complete, then reply without calling a tool: that reply ends your run and returns to the parent agent, so state what was produced and where.`;

export function renderSystemPrompt(transcriptPath: string): string {
  return SUBZERO_SYSTEM_PROMPT.replaceAll(TRANSCRIPT_PATH_PLACEHOLDER, transcriptPath);
}

export const BASH_TOOL_SCHEMA = {
  type: "function",
  name: "bash",
  description:
    "Run a bash command (bash -lc) in the workdir. Returns combined stdout and stderr and the exit code; the process is killed after timeout_s seconds (default 120). For a job that should keep running, start it detached and log to a file: nohup CMD > LOG 2>&1 & then read LOG later.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string" },
      timeout_s: {
        type: "integer",
        minimum: 1,
        maximum: 86400,
        description: "Seconds before the command is killed (1-86400, default 120).",
      },
      description: {
        type: "string",
        description:
          "Short human-readable description of what this command does, e.g. 'Run unit tests for packages/core'.",
      },
    },
    required: ["command", "description"],
    additionalProperties: false,
  },
} satisfies BashToolSchema;
