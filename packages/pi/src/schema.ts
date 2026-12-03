import { resolve } from "node:path";
import { Type } from "typebox";
import { z } from "zod";

export const DEFAULT_TOOL_NAME = "subagent";
export const MAX_PARALLEL_TASKS = 8;
export const MAX_CONCURRENCY = 4;

export const ThinkingLevelSchema = z.enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
export type ThinkingLevel = z.infer<typeof ThinkingLevelSchema>;

export const SubagentTaskSchema = z.object({
  description: z.string().trim().min(1),
  prompt: z.string().trim().min(1),
  name: z.string().trim().min(1).optional(),
  cwd: z.string().trim().min(1).optional(),
  model: z.string().trim().min(1).optional(),
  thinking: ThinkingLevelSchema.optional(),
});

export const SubagentParamsSchema = z
  .object({
    description: z.string().trim().min(1).optional(),
    prompt: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).optional(),
    cwd: z.string().trim().min(1).optional(),
    model: z.string().trim().min(1).optional(),
    thinking: ThinkingLevelSchema.optional(),
    tasks: z.array(SubagentTaskSchema).min(1).max(MAX_PARALLEL_TASKS).optional(),
  })
  .superRefine((value, ctx) => {
    const hasPrompt = value.prompt !== undefined;
    const hasTasks = value.tasks !== undefined;
    if (hasPrompt === hasTasks) {
      ctx.addIssue({
        code: "custom",
        message: 'Provide either "prompt" (single delegation) or "tasks" (parallel delegation), not both.',
      });
    }
    if (hasPrompt && value.description === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["description"],
        message: '"description" is required for single-task delegation.',
      });
    }
  });

export type SubagentTaskInput = z.infer<typeof SubagentTaskSchema>;
export type SubagentParamsInput = z.infer<typeof SubagentParamsSchema>;

export interface DelegatedTask {
  readonly description: string;
  readonly prompt: string;
  readonly name?: string;
  readonly cwd: string;
  readonly model?: string;
  readonly thinking?: ThinkingLevel;
}

export type SubagentRequest =
  | { readonly mode: "single"; readonly task: DelegatedTask }
  | { readonly mode: "parallel"; readonly tasks: readonly [DelegatedTask, ...DelegatedTask[]] };

export class SubagentParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubagentParamsError";
  }
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${path}${issue.message}`;
    })
    .join("; ");
}

function resolveTask(
  input: SubagentTaskInput,
  defaults: { cwd: string; model?: string; thinking?: ThinkingLevel },
): DelegatedTask {
  return {
    description: input.description,
    prompt: input.prompt,
    ...(input.name === undefined ? {} : { name: input.name }),
    cwd: resolve(defaults.cwd, input.cwd ?? "."),
    ...(input.model ?? defaults.model ? { model: input.model ?? defaults.model } : {}),
    ...(input.thinking ?? defaults.thinking ? { thinking: input.thinking ?? defaults.thinking } : {}),
  };
}

export function parseSubagentRequest(raw: unknown, options: { defaultCwd: string }): SubagentRequest {
  const parsed = SubagentParamsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SubagentParamsError(formatZodError(parsed.error));
  }
  const data = parsed.data;

  if (data.tasks !== undefined) {
    const defaults = {
      cwd: resolve(options.defaultCwd, data.cwd ?? "."),
      model: data.model,
      thinking: data.thinking,
    };
    const [first, ...rest] = data.tasks.map((task) => resolveTask(task, defaults));
    if (first === undefined) {
      throw new SubagentParamsError('"tasks" must contain at least one task.');
    }
    return { mode: "parallel", tasks: [first, ...rest] };
  }

  if (data.prompt === undefined || data.description === undefined) {
    throw new SubagentParamsError('Single-task delegation requires both "description" and "prompt".');
  }
  return {
    mode: "single",
    task: resolveTask(
      {
        description: data.description,
        prompt: data.prompt,
        name: data.name,
        cwd: data.cwd,
        model: data.model,
        thinking: data.thinking,
      },
      { cwd: options.defaultCwd },
    ),
  };
}

const ThinkingLevelType = Type.Union(
  [
    Type.Literal("off"),
    Type.Literal("minimal"),
    Type.Literal("low"),
    Type.Literal("medium"),
    Type.Literal("high"),
    Type.Literal("xhigh"),
    Type.Literal("max"),
  ],
  { description: "Reasoning effort for the child model (default: inherit the parent session)." },
);

const SubagentTaskType = Type.Object({
  description: Type.String({ minLength: 1, description: "Short human-readable summary of this delegated task." }),
  prompt: Type.String({
    minLength: 1,
    description: "Complete, self-contained instructions for the subagent. There is no interactive user.",
  }),
  name: Type.Optional(Type.String({ minLength: 1, description: "Optional label for this child." })),
  cwd: Type.Optional(
    Type.String({ minLength: 1, description: "Working directory for this child (overrides the top-level cwd)." }),
  ),
  model: Type.Optional(
    Type.String({
      minLength: 1,
      description: 'Model id or "provider/id", optionally with ":<thinking>" (default: inherit parent model).',
    }),
  ),
  thinking: Type.Optional(ThinkingLevelType),
});

export const SubagentToolParameters = Type.Object({
  description: Type.Optional(
    Type.String({ minLength: 1, description: "Short human-readable summary (required with prompt)." }),
  ),
  prompt: Type.Optional(
    Type.String({
      minLength: 1,
      description: "Complete task instructions for single-task delegation (mutually exclusive with tasks).",
    }),
  ),
  name: Type.Optional(Type.String({ minLength: 1, description: "Optional label for the child." })),
  cwd: Type.Optional(
    Type.String({ minLength: 1, description: "Working directory for the child (default: current session cwd)." }),
  ),
  model: Type.Optional(
    Type.String({
      minLength: 1,
      description: 'Model id or "provider/id", optionally with ":<thinking>" (default: current session model).',
    }),
  ),
  thinking: Type.Optional(ThinkingLevelType),
  tasks: Type.Optional(
    Type.Array(SubagentTaskType, {
      minItems: 1,
      maxItems: MAX_PARALLEL_TASKS,
      description: `1-${MAX_PARALLEL_TASKS} tasks to run in parallel (up to ${MAX_CONCURRENCY} concurrent).`,
    }),
  ),
});
