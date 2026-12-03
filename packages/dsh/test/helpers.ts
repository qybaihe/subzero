import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "@deepseek-ai/cordis";
import type { Volatile } from "@deepseek-ai/cordis";
import type { Agent, AgentOptions, Inbox, Model } from "@deepseek-ai/dsh-agent";
import { AttachmentStore } from "@deepseek-ai/dsh-attachment";
import type {
  AttachmentId as AttachmentIdType,
  ImageAttachmentLimits,
  ImageAttachmentRef,
  SaveImageAttachment,
  StoredImageAttachment,
} from "@deepseek-ai/dsh-attachment";
import { LlmAdapter, LlmRuntime } from "@deepseek-ai/dsh-llm";
import type { GenerateOptions, MessageId, StreamChunk, TokenUsage as DshTokenUsage } from "@deepseek-ai/dsh-llm";
import { SandboxPolicyService } from "@deepseek-ai/dsh-sandbox-policy";
import type { SandboxPolicyRequest } from "@deepseek-ai/dsh-sandbox-policy";
import type { SandboxExecutionPolicy } from "@deepseek-ai/dsh-sandbox";
import { SessionStore } from "@deepseek-ai/dsh-session";
import type { EpochHeader, Session, SessionId } from "@deepseek-ai/dsh-session";
import { ShellExecutor } from "@deepseek-ai/dsh-shell";
import type { ShellExecRequest, ShellExecSpec, ShellExecution, ShellRunResult } from "@deepseek-ai/dsh-shell";
import { SubagentRuntime } from "@deepseek-ai/dsh-subagent";
import type {
  SubagentActivation,
  SubagentActivationSpec,
  SubagentResult,
} from "@deepseek-ai/dsh-subagent";
import { parseReasoningEffortId, parseSessionId, parseToolCallId } from "../src/ids.js";

export function volatileNumber(value: number): Volatile<number> {
  return { get: () => value };
}

export function createTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeTempDir(path: string): void {
  rmSync(path, { recursive: true, force: true });
}

export type StreamScript = (options: GenerateOptions, callIndex: number) => AsyncIterable<StreamChunk>;

export class ScriptedLlmAdapter extends LlmAdapter {
  readonly calls: GenerateOptions[] = [];
  contextWindow: number | undefined = 200_000;

  constructor(private readonly script: StreamScript) {
    super();
  }

  override async resolveModel(provider: string, model: string) {
    return {
      provider,
      id: model,
      name: model,
      ...(this.contextWindow === undefined ? {} : { context: { contextWindow: this.contextWindow } }),
      reasoning: {
        efforts: ["none", "low", "medium", "high", "xhigh", "max", "off"].map((id) => ({
          id: parseReasoningEffortId(id),
          name: id,
        })),
      },
    };
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const index = this.calls.length;
    this.calls.push(options);
    return this.script(options, index);
  }
}

export function textChunks(text: string, usage: DshTokenUsage = { inputTokens: 100, outputTokens: 20 }): StreamChunk[] {
  return [
    { type: "block-start", index: 0, blockType: "text" },
    { type: "text-delta", index: 0, text },
    { type: "block-end", index: 0, block: { type: "text", text } },
    { type: "usage", usage },
    { type: "finish", reason: { kind: "stop" } },
  ];
}

export function bashChunks(
  calls: readonly { callId: string; command: string; timeout_s?: number }[],
  usage: DshTokenUsage = { inputTokens: 100, outputTokens: 20 },
): StreamChunk[] {
  const chunks: StreamChunk[] = [];
  for (const [index, call] of calls.entries()) {
    const args = JSON.stringify({
      command: call.command,
      description: `Run ${call.callId}`,
      ...(call.timeout_s === undefined ? {} : { timeout_s: call.timeout_s }),
    });
    chunks.push(
      { type: "block-start", index, blockType: "tool-call" },
      { type: "tool-call-delta", index, id: parseToolCallId(call.callId), name: "bash", argumentsDelta: args },
      {
        type: "block-end",
        index,
        block: { type: "tool-call", id: parseToolCallId(call.callId), name: "bash", arguments: args },
      },
    );
  }
  chunks.push({ type: "usage", usage }, { type: "finish", reason: { kind: "tool-calls" } });
  return chunks;
}

export async function* fromChunks(chunks: readonly StreamChunk[]): AsyncIterable<StreamChunk> {
  for (const chunk of chunks) {
    yield chunk;
  }
}

export type ShellHandler = (spec: ShellExecSpec) => Promise<ShellRunResult> | ShellRunResult;

export function makeShellRunResult(overrides: Partial<ShellRunResult> = {}): ShellRunResult {
  return {
    exitCode: 0,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 120_000,
    stdout: { text: "", truncated: false },
    stderr: { text: "", truncated: false },
    ...overrides,
  };
}

export class TestShellExecutor extends ShellExecutor {
  readonly resolveCalls: ShellExecRequest[] = [];
  readonly executeCalls: ShellExecSpec[] = [];

  constructor(
    ctx: Context,
    public handler: ShellHandler = () => makeShellRunResult(),
  ) {
    super(ctx);
  }

  override get sandboxMode(): "workspace-write" {
    return "workspace-write";
  }

  override resolve(request: ShellExecRequest): ShellExecSpec {
    this.resolveCalls.push(request);
    return {
      command: request.command,
      workdir: request.workdir ?? process.cwd(),
      timeoutMs: request.timeoutMs ?? 120_000,
      onExpiry: request.onExpiry ?? "kill",
      stdoutMaxBytes: request.stdoutMaxBytes ?? 64_000,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
      ...(request.env === undefined ? {} : { env: request.env }),
      ...(request.dshEnv === undefined ? {} : { dshEnv: request.dshEnv }),
      sandboxPolicy: request.sandboxPolicy,
    };
  }

  override async execute(spec: ShellExecSpec): Promise<ShellExecution> {
    this.executeCalls.push(spec);
    if (spec.signal?.aborted) {
      throw spec.signal.reason;
    }
    const resultPromise = Promise.resolve().then(() => this.handler(spec));
    return {
      status: "running",
      exitCode: null,
      signal: null,
      observed: {
        stdout: { readFrom: () => ({ text: "", lossy: false, nextOffset: 0 }) },
        stderr: { readFrom: () => ({ text: "", lossy: false, nextOffset: 0 }) },
      },
      done: resultPromise.then(() => undefined, () => undefined),
      readOutput: () => ({ delta: "", lossy: false }),
      kill: () => false,
      result: () => resultPromise,
    };
  }
}

export function runRealBash(spec: ShellExecSpec): Promise<ShellRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", spec.command], {
      cwd: spec.workdir,
      env: { ...process.env, ...spec.dshEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, spec.timeoutMs);
    const onAbort = (): void => {
      aborted = true;
      child.kill("SIGTERM");
    };
    spec.signal?.addEventListener("abort", onAbort, { once: true });
    child.on("error", (error) => {
      clearTimeout(timer);
      spec.signal?.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      spec.signal?.removeEventListener("abort", onAbort);
      resolve(
        makeShellRunResult({
          exitCode,
          signal,
          timedOut,
          aborted: aborted && !timedOut,
          timeoutMs: spec.timeoutMs,
          stdout: { text: stdout, truncated: false },
          stderr: { text: stderr, truncated: false },
        }),
      );
    });
  });
}

function isAttachmentId(value: string): value is AttachmentIdType {
  return value.trim().length > 0;
}

export function parseAttachmentId(value: string): AttachmentIdType {
  if (!isAttachmentId(value)) {
    throw new Error("attachment id must be a non-empty string");
  }
  return value;
}

export class TestAttachmentStore extends AttachmentStore {
  readonly saved: SaveImageAttachment[] = [];
  readonly imageLimits: ImageAttachmentLimits = {
    maxImageBytes: 10_000_000,
    maxImagesPerMessage: 16,
    maxMessageImageBytes: 20_000_000,
    maxImagePixels: 40_000_000,
    maxImageDimension: 8192,
    mediaTypes: ["image/png", "image/jpeg", "image/gif", "image/webp"],
  };

  override validateImage(): Promise<void> {
    return Promise.resolve();
  }

  override saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    this.saved.push(input);
    const digest = createHash("sha256").update(input.data).digest("hex");
    return Promise.resolve({
      attachmentId: parseAttachmentId(digest),
      mediaType: input.mediaType,
      bytes: input.data.byteLength,
      width: 1,
      height: 1,
    });
  }

  override readImage(ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
    const match = this.saved.find(
      (entry) => createHash("sha256").update(entry.data).digest("hex") === ref.attachmentId,
    );
    if (match === undefined) {
      return Promise.reject(new Error("unknown attachment"));
    }
    return Promise.resolve({ ref, data: match.data });
  }

  override imageHostPath(ref: ImageAttachmentRef): string {
    return `/tmp/attachments/${ref.attachmentId}.${ref.mediaType === "image/png" ? "png" : "bin"}`;
  }
}

export class TestSandboxPolicyService extends SandboxPolicyService {
  constructor(ctx: Context, mode: "read-only" | "workspace-write" | "danger-full-access" = "workspace-write") {
    super(ctx, { mode });
  }

  override overrideOf(): undefined {
    return undefined;
  }

  override resolve(request: SandboxPolicyRequest = {}): SandboxExecutionPolicy {
    return {
      mode: this.defaultMode,
      workspaceRoot: request.session?.header.cwd ?? this.workspaceRoot,
      ...(request.session === undefined ? {} : { sessionId: request.session.id }),
    };
  }
}

export class TestSubagentRuntime extends SubagentRuntime {
  readonly activations: SubagentActivationSpec[] = [];
  fallbackResult: SubagentResult = {
    output: [{ type: "text", text: "spawn fallback summary" }],
    stopReason: "completed",
  };
  disposedActivations = 0;
  onStartActivation?: (spec: SubagentActivationSpec) => Promise<SubagentResult>;

  override startActivation(
    spec: SubagentActivationSpec & { readonly childId: SessionId },
  ): Promise<SubagentActivation & { readonly messageId: MessageId }>;
  override startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>;
  override async startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation> {
    this.activations.push(spec);
    if (spec.childId !== undefined) {
      throw new Error("unexpected reserved childId in external fallback");
    }
    spec.signal.throwIfAborted();
    const result = this.onStartActivation === undefined ? Promise.resolve(this.fallbackResult) : this.onStartActivation(spec);
    return {
      childId: parseSessionId(randomUUID()),
      name: "agent-fallback",
      result,
      dispose: () => {
        this.disposedActivations += 1;
        return Promise.resolve();
      },
    };
  }
}

export function createFakeAgent(
  ctx: Context,
  session: Session,
  options: AgentOptions = {},
): Agent {
  const model: Model = {
    current: () => undefined,
    select: () => undefined,
  };
  const inbox: Inbox = {
    nextTurn: [],
    nextStep: [],
    clear: () => undefined,
    append: () => undefined,
    prepend: () => undefined,
    replace: () => false,
    remove: () => false,
    splice: () => [],
  };
  return {
    id: session.id,
    options,
    session,
    model,
    inbox,
    status: "idle",
    ctx,
    cancel: () => undefined,
    whenIdle: () => Promise.resolve(),
    runMaintenance: (task) => task(new AbortController().signal),
    send: () => undefined,
    followup: () => undefined,
    steer: () => undefined,
    inject: () => undefined,
  };
}

export interface TestHarness {
  readonly ctx: Context;
  readonly llm: LlmRuntime;
  readonly adapter: ScriptedLlmAdapter;
  readonly subagents: TestSubagentRuntime;
  readonly shell: TestShellExecutor;
  readonly attachments: TestAttachmentStore;
  readonly sessions: SessionStore;
  readonly parentSession: Session;
  readonly parent: Agent;
  readonly workspaceDir: string;
  makeParent(headers?: EpochHeader, options?: AgentOptions): Agent;
  dispose(): Promise<void>;
}

export async function createTestHarness(options: {
  readonly script?: StreamScript;
  readonly shellHandler?: ShellHandler;
  readonly parentHeaders?: EpochHeader;
  readonly parentOptions?: AgentOptions;
} = {}): Promise<TestHarness> {
  const ctx = new Context();
  const workspaceDir = createTempDir("subzero-dsh-test-");
  const adapter = new ScriptedLlmAdapter(options.script ?? ((_opts, index) => fromChunks(textChunks(`reply ${index}`))));
  const llm = new LlmRuntime(ctx);
  llm.registerAdapter(["test-provider"], adapter);
  const subagents = new TestSubagentRuntime(ctx, {
    maxDepth: volatileNumber(1),
    maxActiveSubagents: volatileNumber(8),
  });
  subagents.registerProvider({
    name: "spawn",
    capabilities: { agentOptions: true, agentPreset: true, outputSchema: true, depthLimit: true },
    inheritsParentContext: false,
    start: () => Promise.reject(new Error("use startActivation for local spawn")),
  });
  const shell = new TestShellExecutor(ctx, options.shellHandler);
  const attachments = new TestAttachmentStore(ctx);
  new TestSandboxPolicyService(ctx);
  const sessions = new SessionStore(ctx);

  const makeParent = (headers?: EpochHeader, agentOptions?: AgentOptions): Agent => {
    const session = sessions.create(parseSessionId(randomUUID()), {
      meta: { cwd: workspaceDir },
    });
    if (headers !== undefined) {
      session.append("request/header", { header: headers, reason: "initial" });
    }
    return createFakeAgent(ctx, session, agentOptions);
  };

  const parent = makeParent(
    options.parentHeaders ?? {
      config: {
        provider: "test-provider",
        model: "claude-opus-4-8",
        reasoningEffort: parseReasoningEffortId("high"),
        maxTokens: 4096,
      },
    },
    options.parentOptions ?? { maxTokens: 4096 },
  );

  return {
    ctx,
    llm,
    adapter,
    subagents,
    shell,
    attachments,
    sessions,
    parentSession: parent.session,
    parent,
    workspaceDir,
    makeParent,
    dispose: async () => {
      await ctx.fiber.dispose();
      removeTempDir(workspaceDir);
    },
  };
}
