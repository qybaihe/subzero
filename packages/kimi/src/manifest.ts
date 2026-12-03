import { z } from "zod";

export const PLUGIN_NAME_REGEX = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*(@[A-Za-z0-9_-]+)?$/;
export const MAX_MCP_TIMEOUT_MS = 2_147_483_647;

export const McpTimeoutMsSchema = z.number().int().min(1).max(MAX_MCP_TIMEOUT_MS);

const McpCommonFields = {
  enabled: z.boolean().optional(),
  deferred: z.boolean().optional(),
  startupTimeoutMs: McpTimeoutMsSchema.optional(),
  toolTimeoutMs: McpTimeoutMsSchema.optional(),
  enabledTools: z.array(z.string()).optional(),
  disabledTools: z.array(z.string()).optional(),
} as const;

export const McpStdioServerSchema = z.object({
  transport: z.literal("stdio"),
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  cwd: z.string().optional(),
  ...McpCommonFields,
});

export const HookDefSchema = z.object({
  event: z.enum([
    "PreToolUse",
    "PostToolUse",
    "PostToolUseFailure",
    "PermissionRequest",
    "PermissionResult",
    "UserPromptSubmit",
    "UserPromptQueued",
    "TurnStarted",
    "Stop",
    "StopFailure",
    "Interrupt",
    "SessionStart",
    "SessionEnd",
    "SessionHeartbeat",
    "SubagentStart",
    "SubagentStop",
    "TaskStarted",
    "PreCompact",
    "PostCompact",
    "Notification",
  ]),
  matcher: z.string().optional(),
  command: z.string().min(1),
  timeout: z.number().int().min(1).max(600).optional(),
});

const RelativePathListSchema = z.union([z.string(), z.array(z.string())]);

export const KimiPluginManifestSchema = z.object({
  name: z.string().trim().min(1).regex(PLUGIN_NAME_REGEX),
  version: z.string().optional(),
  description: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  author: z
    .union([z.string(), z.object({ name: z.string().optional(), email: z.string().optional() })])
    .optional(),
  homepage: z.string().optional(),
  license: z.string().optional(),
  skills: RelativePathListSchema.optional(),
  agents: RelativePathListSchema.optional(),
  sessionStart: z.object({ skill: z.string().trim().min(1) }).optional(),
  mcpServers: z.record(z.string().trim().min(1), McpStdioServerSchema).optional(),
  hooks: z.array(HookDefSchema).optional(),
  commands: RelativePathListSchema.optional(),
  interface: z
    .object({
      displayName: z.string().optional(),
      shortDescription: z.string().optional(),
      longDescription: z.string().optional(),
      developerName: z.string().optional(),
      websiteURL: z.string().optional(),
      defaultLocale: z.string().optional(),
      locales: z.string().optional(),
    })
    .optional(),
  skillInstructions: z.string().optional(),
  systemPrompt: z.string().optional(),
  systemPromptPath: z.string().optional(),
});

export type KimiPluginManifest = z.infer<typeof KimiPluginManifestSchema>;

export const McpJsonFileSchema = z.object({
  mcpServers: z.record(z.string().trim().min(1), McpStdioServerSchema),
});

export type McpJsonFile = z.infer<typeof McpJsonFileSchema>;

export const AgentFrontmatterSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional(),
  description: z.string().trim().min(1),
  whenToUse: z.string().optional(),
  override: z.boolean().optional(),
  tools: z.union([z.array(z.string()), z.string()]).optional(),
  disallowedTools: z.union([z.array(z.string()), z.string()]).optional(),
  subagents: z.union([z.array(z.string()), z.string()]).optional(),
});

export type AgentFrontmatter = z.infer<typeof AgentFrontmatterSchema>;

export const SkillFrontmatterSchema = z.object({
  name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  description: z.string().trim().min(1),
  "disable-model-invocation": z.boolean().optional(),
});

export type SkillFrontmatter = z.infer<typeof SkillFrontmatterSchema>;

export const PreToolUsePayloadSchema = z.object({
  hook_event_name: z.string().optional(),
  session_id: z.string().optional(),
  cwd: z.string().optional(),
  tool_name: z.string().min(1),
  tool_input: z.record(z.string(), z.unknown()).optional(),
  tool_call_id: z.string().optional(),
});

export type PreToolUsePayload = z.infer<typeof PreToolUsePayloadSchema>;

export const PreToolUseDenyOutputSchema = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.literal("PreToolUse"),
    permissionDecision: z.literal("deny"),
    permissionDecisionReason: z.string().min(1),
  }),
});

export type PreToolUseDenyOutput = z.infer<typeof PreToolUseDenyOutputSchema>;

export const InstalledPluginRecordSchema = z
  .object({
    id: z.string().min(1),
    root: z.string().min(1),
    source: z.string().optional(),
    origin: z.string().optional(),
    enabled: z.boolean(),
    state: z.string().optional(),
    installedAt: z.string().optional(),
    updatedAt: z.string().optional(),
    originalSource: z.string().optional(),
    manifest: KimiPluginManifestSchema.optional(),
    capabilities: z
      .object({
        mcpServers: z.record(z.string(), z.object({ enabled: z.boolean() })).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type InstalledPluginRecord = z.infer<typeof InstalledPluginRecordSchema>;

export const InstalledPluginsFileSchema = z
  .object({
    version: z.literal(1),
    plugins: z.array(InstalledPluginRecordSchema),
  })
  .passthrough();

export type InstalledPluginsFile = z.infer<typeof InstalledPluginsFileSchema>;
