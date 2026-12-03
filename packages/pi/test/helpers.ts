import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DefaultResourceLoader,
  ModelRegistry,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  createAgentSession,
  type AgentSession,
  type ExtensionToolContext,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { InMemoryCredentialStore, fauxProvider, type FauxProviderHandle } from "@earendil-works/pi-ai";
import {
  SubagentToolDetailsSchema,
  createSubzeroExtension,
  type SubagentToolDetails,
  type SubzeroPiOptions,
} from "../src/index.js";

export const FAUX_PROVIDER = "faux";
export const FAUX_MODEL_ID = "faux-frontier";

export interface TestHarness {
  readonly workdir: string;
  readonly agentDir: string;
  readonly sessionsRoot: string;
  readonly faux: FauxProviderHandle;
  readonly runtime: ModelRuntime;
  readonly registry: ModelRegistry;
  readonly session: AgentSession;
  getTool(name?: string): ToolDefinition;
  callTool(
    params: unknown,
    options?: {
      readonly toolName?: string;
      readonly toolCallId?: string;
      readonly signal?: AbortSignal;
      readonly onUpdate?: (partial: { text: string; details: SubagentToolDetails | undefined }) => void;
    },
  ): Promise<{ text: string; details: SubagentToolDetails }>;
  createToolContext(toolCallId: string, signal?: AbortSignal): ExtensionToolContext;
  dispose(): void;
}

export async function createHarness(
  options: SubzeroPiOptions & {
    readonly extraExtensionFactories?: NonNullable<
      ConstructorParameters<typeof DefaultResourceLoader>[0]["extensionFactories"]
    >;
  } = {},
): Promise<TestHarness> {
  const tempDir = mkdtempSync(join(tmpdir(), "subzero-pi-test-"));
  const workdir = join(tempDir, "work");
  const agentDir = join(tempDir, "agent");
  const sessionsRoot = join(tempDir, "sessions");
  mkdirSync(workdir, { recursive: true });

  const faux = fauxProvider({
    provider: FAUX_PROVIDER,
    models: [
      {
        id: FAUX_MODEL_ID,
        reasoning: true,
        contextWindow: 200_000,
        maxTokens: 8_192,
        cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2.5 },
      },
    ],
  });

  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  runtime.registerNativeProvider(faux.provider);
  await runtime.setRuntimeApiKey(FAUX_PROVIDER, "faux-test-key");
  await runtime.refresh();
  const registry = new ModelRegistry(runtime);

  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false } });
  const resourceLoader = new DefaultResourceLoader({
    cwd: workdir,
    agentDir,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    extensionFactories: [
      ...(options.extraExtensionFactories ?? []),
      { name: "subzero", factory: createSubzeroExtension({ sessionsRoot, ...options }) },
    ],
  });
  await resourceLoader.reload();

  const model = faux.getModel();
  const { session } = await createAgentSession({
    cwd: workdir,
    agentDir,
    modelRuntime: runtime,
    model,
    thinkingLevel: "medium",
    resourceLoader,
    settingsManager,
    sessionManager: SessionManager.inMemory(workdir),
    noTools: "builtin",
  });
  await session.bindExtensions({ mode: "print" });

  const getTool = (name = options.toolName ?? "subagent"): ToolDefinition => {
    const tool = session.getToolDefinition(name);
    if (tool === undefined) {
      throw new Error(`Tool "${name}" was not registered. Active tools: ${session.getActiveToolNames().join(", ")}`);
    }
    return tool;
  };

  let callCounter = 0;
  return {
    workdir,
    agentDir,
    sessionsRoot,
    faux,
    runtime,
    registry,
    session,
    getTool,
    createToolContext(toolCallId, signal) {
      return session.extensionRunner.createToolContext(toolCallId, signal);
    },
    async callTool(params, callOptions = {}) {
      callCounter += 1;
      const toolCallId = callOptions.toolCallId ?? `call-${callCounter}`;
      const tool = getTool(callOptions.toolName);
      const ctx = session.extensionRunner.createToolContext(toolCallId, callOptions.signal);
      const onUpdate = callOptions.onUpdate;
      const result = await tool.execute(
        toolCallId,
        params,
        callOptions.signal,
        onUpdate === undefined
          ? undefined
          : (partial) => {
              const text = partial.content.find((part) => part.type === "text");
              onUpdate({
                text: text?.type === "text" ? text.text : "",
                details: SubagentToolDetailsSchema.optional().parse(partial.details),
              });
            },
        ctx,
      );
      const details = SubagentToolDetailsSchema.parse(result.details);
      return {
        text: result.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
        details,
      };
    },
    dispose() {
      session.dispose();
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}
