import { execFile, execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type RecordedHttpRequest,
  ensureServerBuilt,
  findCodexBinary,
  makeTempDir,
  openAiBashReply,
  openAiNamespacedToolCallReply,
  openAiSseReply,
  openAiTextReply,
  packageRoot,
  removeTempDir,
  startMockHttpServer,
} from "./helpers.js";

const execFileAsync = promisify(execFile);
const codexBin = findCodexBinary();
const describeWithCodex = codexBin !== undefined && process.platform !== "win32" ? describe : describe.skip;

const InstalledPluginSchema = z.object({
  pluginId: z.literal("subzero@subzero-local"),
  installedPath: z.string(),
});

const SessionRecordSchema = z.object({
  session_id: z.string().min(1),
  cwd: z.string(),
  codex_pid: z.number().int().positive(),
  updated_at: z.string(),
});

type SessionRecord = z.infer<typeof SessionRecordSchema>;

const ProcessRowSchema = z.object({
  pid: z.number().int().positive(),
  ppid: z.number().int().nonnegative(),
  command: z.string(),
});

type ProcessRow = z.infer<typeof ProcessRowSchema>;

const FunctionCallOutputSchema = z.object({
  type: z.literal("function_call_output"),
  call_id: z.string(),
  output: z.union([
    z.string(),
    z.array(z.object({ type: z.literal("input_text"), text: z.string() })),
  ]),
});

function functionCallOutputText(request: RecordedHttpRequest | undefined, callId: string): string {
  const items = z.array(z.unknown()).parse(request?.body.input ?? []);
  const outputs = items
    .map((item) => FunctionCallOutputSchema.safeParse(item))
    .filter((parsed) => parsed.success && parsed.data.call_id === callId)
    .map((parsed) => (parsed.success ? parsed.data.output : ""));
  const last = outputs.at(-1);
  return Array.isArray(last) ? last.map((part) => part.text).join("\n") : (last ?? "");
}

function listSessionRecords(codexHome: string): readonly SessionRecord[] {
  const sessionsDir = join(codexHome, "subzero", "sessions");
  if (!existsSync(sessionsDir)) {
    return [];
  }
  return readdirSync(sessionsDir)
    .filter((name) => name.endsWith(".json") && !name.startsWith("."))
    .map((name) =>
      SessionRecordSchema.parse(JSON.parse(readFileSync(join(sessionsDir, name), "utf8"))),
    );
}

async function waitForSessionRecords(
  codexHome: string,
  count: number,
): Promise<readonly SessionRecord[]> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const records = listSessionRecords(codexHome);
    if (records.length >= count) {
      return records;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${count} session records in ${codexHome}`);
}

function snapshotProcesses(): ReadonlyMap<number, ProcessRow> {
  const raw = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,command="], { encoding: "utf8" });
  const processes = new Map<number, ProcessRow>();
  for (const line of raw.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    const row = ProcessRowSchema.parse({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      command: match[3],
    });
    processes.set(row.pid, row);
  }
  return processes;
}

function snapshotAncestors(processes: ReadonlyMap<number, ProcessRow>, pid: number): readonly number[] {
  const ancestors: number[] = [];
  let current = processes.get(pid)?.ppid;
  for (let depth = 0; depth < 16 && current !== undefined && current > 1; depth += 1) {
    ancestors.push(current);
    current = processes.get(current)?.ppid;
  }
  return ancestors;
}

function captureMcpRelationForRecord(record: SessionRecord): {
  readonly codexPid: number;
  readonly codexPpid: number | undefined;
  readonly codexCommand: string | undefined;
  readonly mcpPid: number;
  readonly mcpPpid: number | undefined;
  readonly mcpAncestors: readonly number[];
} {
  const processes = snapshotProcesses();
  const matches = [...processes.values()].filter(
    (proc) =>
      proc.command.includes("dist/mcp-server.js") &&
      snapshotAncestors(processes, proc.pid).includes(record.codex_pid),
  );
  expect(matches).toHaveLength(1);
  const mcp = matches[0];
  if (mcp === undefined) {
    throw new Error(`No plugin MCP server found under Codex PID ${record.codex_pid}`);
  }
  const codexProc = processes.get(record.codex_pid);
  return {
    codexPid: record.codex_pid,
    codexPpid: codexProc?.ppid,
    codexCommand: codexProc?.command,
    mcpPid: mcp.pid,
    mcpPpid: processes.get(mcp.pid)?.ppid,
    mcpAncestors: snapshotAncestors(processes, mcp.pid),
  };
}

describeWithCodex("Codex SessionStart workdir end-to-end", () => {
  const tempDirs: string[] = [];

  beforeAll(() => {
    ensureServerBuilt();
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      removeTempDir(dir);
    }
  });

  async function installIsolatedPlugin(): Promise<{
    readonly root: string;
    readonly codexHome: string;
    readonly projectDir: string;
    readonly installedPath: string;
  }> {
    const root = realpathSync(makeTempDir("subzero-codex-e2e-"));
    tempDirs.push(root);
    const marketplaceDir = join(root, "marketplace");
    const pluginDir = join(marketplaceDir, "plugins", "subzero");
    const codexHome = join(root, "codex-home");
    const projectDir = join(root, "user-project");
    mkdirSync(join(marketplaceDir, ".agents", "plugins"), { recursive: true });
    mkdirSync(pluginDir, { recursive: true });
    mkdirSync(codexHome, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    for (const entry of [".codex-plugin", ".mcp.json", "hooks", "skills", "dist"]) {
      cpSync(join(packageRoot, entry), join(pluginDir, entry), { recursive: true });
    }
    writeFileSync(
      join(marketplaceDir, ".agents", "plugins", "marketplace.json"),
      JSON.stringify({
        name: "subzero-local",
        plugins: [{ name: "subzero", source: { source: "local", path: "./plugins/subzero" } }],
      }),
    );

    const env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: process.env.HOME ?? root,
      CODEX_HOME: codexHome,
    };
    const bin = codexBin ?? "codex";
    await execFileAsync(bin, ["plugin", "marketplace", "add", marketplaceDir, "--json"], { env });
    const added = InstalledPluginSchema.parse(
      JSON.parse(
        (await execFileAsync(bin, ["plugin", "add", "subzero@subzero-local", "--json"], { env })).stdout,
      ),
    );
    return { root, codexHome, projectDir, installedPath: added.installedPath };
  }

  function writeProviderConfig(options: {
    readonly codexHome: string;
    readonly providers: Readonly<Record<string, string>>;
  }): void {
    const configPath = join(options.codexHome, "config.toml");
    const existingConfig = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
    const entries = Object.entries(options.providers);
    const defaultProvider = entries[0]?.[0] ?? "subzero_e2e_mock";
    const sections = entries.flatMap(([id, baseUrl]) => [
      `[model_providers.${id}]`,
      `name = "${id}"`,
      `base_url = "${baseUrl}"`,
      'wire_api = "responses"',
      "",
    ]);
    writeFileSync(
      configPath,
      [
        'model = "gpt-5.1"',
        `model_provider = "${defaultProvider}"`,
        "",
        ...sections,
        existingConfig,
      ].join("\n"),
    );
  }

  async function runCodexExec(options: {
    readonly codexHome: string;
    readonly projectDir: string;
    readonly parentBaseUrl?: string;
    readonly providerId?: string;
    readonly subzeroBaseUrl: string;
    readonly trustHooks: boolean;
    readonly home: string;
  }): Promise<{ readonly stdout: string; readonly pid: number | undefined }> {
    if (options.parentBaseUrl !== undefined) {
      writeProviderConfig({
        codexHome: options.codexHome,
        providers: { subzero_e2e_mock: `${options.parentBaseUrl}/parent/v1` },
      });
    }
    const args = ["exec", "--skip-git-repo-check", "--json"];
    if (options.providerId !== undefined) {
      args.push("-c", `model_provider="${options.providerId}"`);
    }
    if (options.trustHooks) {
      args.push("--dangerously-bypass-hook-trust");
    }
    args.push("Delegate the workspace probe to Subzero without passing workdir.");
    const running = execFileAsync(codexBin ?? "codex", args, {
      cwd: options.projectDir,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: options.home,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        CODEX_HOME: options.codexHome,
        OPENAI_API_KEY: "sk-parent-e2e",
        SUBZERO_API_KEY: "sk-subzero-e2e",
        SUBZERO_API_BASE: options.subzeroBaseUrl,
        SUBZERO_MODEL: "gpt-5.1",
        SUBZERO_CODEX_BIN: codexBin ?? "codex",
      },
      encoding: "utf8",
      timeout: 30_000,
    });
    running.child.stdin?.end();
    const { stdout } = await running;
    return { stdout, pid: running.child.pid };
  }

  it("runs delegate without workdir inside the user project via SessionStart and real codex sandbox", async () => {
    const { root, codexHome, projectDir, installedPath } = await installIsolatedPlugin();
    writeFileSync(join(projectDir, "project-marker.txt"), "real-project-marker\n");
    const stateDir = join(codexHome, "subzero");
    const sessionsDir = join(stateDir, "sessions");
    expect(existsSync(sessionsDir)).toBe(false);

    const parentRequests: RecordedHttpRequest[] = [];
    const subzeroRequests: RecordedHttpRequest[] = [];
    let relation: ReturnType<typeof captureMcpRelationForRecord> | undefined;
    const bashCommand = 'pwd && cat project-marker.txt && echo subzero-ran-here > e2e-output.txt';
    const mock = await startMockHttpServer((req) => {
      if (req.url === "/parent/v1/responses") {
        parentRequests.push(req);
        if (parentRequests.length === 1) {
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_delegate_1", {
            task: "Print pwd, read project-marker.txt, and write e2e-output.txt.",
            max_turns: 3,
          });
        }
        return openAiSseReply([
          {
            type: "message",
            id: "msg_parent_done",
            role: "assistant",
            content: [{ type: "output_text", text: "Delegation finished." }],
          },
        ]);
      }
      if (req.url === "/subzero/v1/responses") {
        subzeroRequests.push(req);
        if (subzeroRequests.length === 1) {
          const records = listSessionRecords(codexHome);
          expect(records).toHaveLength(1);
          const record = records[0];
          if (record === undefined) {
            throw new Error("SessionStart hook did not record a session before delegate ran");
          }
          relation = captureMcpRelationForRecord(record);
          return openAiBashReply("sub_bash_1", bashCommand);
        }
        return openAiTextReply("Verified project cwd and marker.");
      }
      return { status: 404, body: { error: `unexpected path ${req.url}` } };
    });

    try {
      const codexRun = await runCodexExec({
        codexHome,
        projectDir,
        parentBaseUrl: mock.baseUrl,
        subzeroBaseUrl: `${mock.baseUrl}/subzero/v1`,
        trustHooks: true,
        home: root,
      });

      expect(parentRequests).toHaveLength(2);
      expect(subzeroRequests).toHaveLength(2);

      const records = listSessionRecords(codexHome);
      expect(records).toHaveLength(1);
      const recorded = records[0];
      expect(recorded).toBeDefined();
      if (recorded === undefined) {
        throw new Error("missing session record");
      }
      const statePath = join(sessionsDir, `${recorded.session_id}.json`);
      expect(recorded.cwd).toBe(realpathSync(projectDir));
      expect(statSync(stateDir).mode & 0o777).toBe(0o700);
      expect(statSync(sessionsDir).mode & 0o777).toBe(0o700);
      expect(statSync(statePath).mode & 0o777).toBe(0o600);
      expect(existsSync(join(stateDir, "active-workdir.json"))).toBe(false);

      expect(relation).toBeDefined();
      expect(relation?.codexPid).toBe(recorded.codex_pid);
      expect(relation?.mcpAncestors).toContain(recorded.codex_pid);
      expect(relation?.mcpPpid).toBe(recorded.codex_pid);
      expect(relation?.codexCommand).toContain("codex");
      expect(
        recorded.codex_pid === codexRun.pid || relation?.codexPpid === codexRun.pid,
      ).toBe(true);

      const subagentBashOutput = functionCallOutputText(subzeroRequests[1], "sub_bash_1");
      expect(subagentBashOutput).toContain(realpathSync(projectDir));
      expect(subagentBashOutput).toContain("real-project-marker");
      expect(subagentBashOutput).not.toContain("plugins/cache");

      expect(readFileSync(join(projectDir, "e2e-output.txt"), "utf8").trim()).toBe("subzero-ran-here");
      expect(existsSync(join(installedPath, "e2e-output.txt"))).toBe(false);

      const parentToolOutput = functionCallOutputText(parentRequests[1], "call_delegate_1");
      expect(parentToolOutput).toContain("Subzero completed");
      expect(parentToolOutput).toContain("Verified project cwd and marker.");
    } finally {
      await mock.close();
    }
  }, 45_000);

  it("skips untrusted SessionStart hooks and returns actionable workdir guidance", async () => {
    const { root, codexHome, projectDir, installedPath } = await installIsolatedPlugin();
    const sessionsDir = join(codexHome, "subzero", "sessions");
    const parentRequests: RecordedHttpRequest[] = [];
    const subzeroRequests: RecordedHttpRequest[] = [];
    const mock = await startMockHttpServer((req) => {
      if (req.url === "/parent/v1/responses") {
        parentRequests.push(req);
        if (parentRequests.length === 1) {
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_untrusted_1", {
            task: "Attempt to run without workdir.",
            max_turns: 2,
          });
        }
        return openAiSseReply([
          {
            type: "message",
            id: "msg_parent_untrusted",
            role: "assistant",
            content: [{ type: "output_text", text: "Finished." }],
          },
        ]);
      }
      subzeroRequests.push(req);
      return openAiTextReply("should not run");
    });

    try {
      await runCodexExec({
        codexHome,
        projectDir,
        parentBaseUrl: mock.baseUrl,
        subzeroBaseUrl: `${mock.baseUrl}/subzero/v1`,
        trustHooks: false,
        home: root,
      });

      expect(parentRequests).toHaveLength(2);
      expect(subzeroRequests).toHaveLength(0);
      expect(existsSync(sessionsDir)).toBe(false);
      expect(existsSync(join(projectDir, "e2e-output.txt"))).toBe(false);
      expect(existsSync(join(installedPath, "e2e-output.txt"))).toBe(false);

      const parentToolOutput = functionCallOutputText(parentRequests[1], "call_untrusted_1");
      expect(parentToolOutput).toContain("Cannot determine project workdir");
      expect(parentToolOutput).toContain("SessionStart");
      expect(parentToolOutput).toContain("workdir");
    } finally {
      await mock.close();
    }
  }, 45_000);

  it("isolates two concurrent Codex sessions sharing one CODEX_HOME across distinct repositories", async () => {
    const { root, codexHome } = await installIsolatedPlugin();
    const repoA = join(root, "repo-a");
    const repoB = join(root, "repo-b");
    mkdirSync(repoA);
    mkdirSync(repoB);
    writeFileSync(join(repoA, "repo-marker.txt"), "marker-a\n");
    writeFileSync(join(repoB, "repo-marker.txt"), "marker-b\n");

    const parentARequests: RecordedHttpRequest[] = [];
    const parentBRequests: RecordedHttpRequest[] = [];
    const subzeroARequests: RecordedHttpRequest[] = [];
    const subzeroBRequests: RecordedHttpRequest[] = [];
    const relations = new Map<
      string,
      ReturnType<typeof captureMcpRelationForRecord>
    >();

    const mock = await startMockHttpServer(async (req) => {
      if (req.url === "/parent-a/v1/responses") {
        parentARequests.push(req);
        const turn = parentARequests.length;
        if (turn === 1) {
          await waitForSessionRecords(codexHome, 2);
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_a_implicit", {
            task: "Probe repo A implicitly.",
            max_turns: 3,
          });
        }
        if (turn === 2) {
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_a_explicit", {
            task: "Probe repo A explicitly.",
            workdir: repoA,
            max_turns: 3,
          });
        }
        if (turn === 3) {
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_a_cross", {
            task: "Attempt to cross into repo B.",
            workdir: repoB,
            max_turns: 3,
          });
        }
        return openAiSseReply([
          {
            type: "message",
            id: "msg_parent_a_done",
            role: "assistant",
            content: [{ type: "output_text", text: "Session A done." }],
          },
        ]);
      }
      if (req.url === "/parent-b/v1/responses") {
        parentBRequests.push(req);
        if (parentBRequests.length === 1) {
          await waitForSessionRecords(codexHome, 2);
          return openAiNamespacedToolCallReply("mcp__subzero", "delegate", "call_b_implicit", {
            task: "Probe repo B implicitly.",
            max_turns: 3,
          });
        }
        return openAiSseReply([
          {
            type: "message",
            id: "msg_parent_b_done",
            role: "assistant",
            content: [{ type: "output_text", text: "Session B done." }],
          },
        ]);
      }
      if (req.url === "/subzero-a/v1/responses") {
        subzeroARequests.push(req);
        const index = subzeroARequests.length;
        if (index === 1) {
          const recordA = listSessionRecords(codexHome).find((r) => r.cwd === realpathSync(repoA));
          expect(recordA).toBeDefined();
          if (recordA !== undefined) {
            relations.set("A", captureMcpRelationForRecord(recordA));
          }
          return openAiBashReply("sub_a_implicit", "pwd && cat repo-marker.txt");
        }
        if (index === 2) {
          return openAiTextReply("Repo A implicit verified.");
        }
        if (index === 3) {
          return openAiBashReply("sub_a_explicit", "pwd && cat repo-marker.txt");
        }
        return openAiTextReply("Repo A explicit verified.");
      }
      if (req.url === "/subzero-b/v1/responses") {
        subzeroBRequests.push(req);
        if (subzeroBRequests.length === 1) {
          const recordB = listSessionRecords(codexHome).find((r) => r.cwd === realpathSync(repoB));
          expect(recordB).toBeDefined();
          if (recordB !== undefined) {
            relations.set("B", captureMcpRelationForRecord(recordB));
          }
          return openAiBashReply("sub_b_implicit", "pwd && cat repo-marker.txt");
        }
        return openAiTextReply("Repo B implicit verified.");
      }
      return { status: 404, body: { error: `unexpected path ${req.url}` } };
    });

    try {
      writeProviderConfig({
        codexHome,
        providers: {
          subzero_e2e_a: `${mock.baseUrl}/parent-a/v1`,
          subzero_e2e_b: `${mock.baseUrl}/parent-b/v1`,
        },
      });
      const sessionA = runCodexExec({
        codexHome,
        projectDir: repoA,
        providerId: "subzero_e2e_a",
        subzeroBaseUrl: `${mock.baseUrl}/subzero-a/v1`,
        trustHooks: true,
        home: root,
      });
      await waitForSessionRecords(codexHome, 1);
      const sessionB = runCodexExec({
        codexHome,
        projectDir: repoB,
        providerId: "subzero_e2e_b",
        subzeroBaseUrl: `${mock.baseUrl}/subzero-b/v1`,
        trustHooks: true,
        home: root,
      });
      const [runA, runB] = await Promise.all([sessionA, sessionB]);
      expect(runA.stdout).toContain("Session A done.");
      expect(runB.stdout).toContain("Session B done.");

      expect(parentARequests).toHaveLength(4);
      expect(parentBRequests).toHaveLength(2);
      expect(subzeroARequests).toHaveLength(4);
      expect(subzeroBRequests).toHaveLength(2);

      const aImplicitBash = functionCallOutputText(subzeroARequests[1], "sub_a_implicit");
      expect(aImplicitBash).toContain(realpathSync(repoA));
      expect(aImplicitBash).toContain("marker-a");
      expect(aImplicitBash).not.toContain("marker-b");
      expect(aImplicitBash).not.toContain("plugins/cache");

      const aExplicitBash = functionCallOutputText(subzeroARequests[3], "sub_a_explicit");
      expect(aExplicitBash).toContain(realpathSync(repoA));
      expect(aExplicitBash).toContain("marker-a");

      const bImplicitBash = functionCallOutputText(subzeroBRequests[1], "sub_b_implicit");
      expect(bImplicitBash).toContain(realpathSync(repoB));
      expect(bImplicitBash).toContain("marker-b");
      expect(bImplicitBash).not.toContain("marker-a");

      expect(functionCallOutputText(parentARequests[1], "call_a_implicit")).toContain(
        "Repo A implicit verified.",
      );
      expect(functionCallOutputText(parentARequests[2], "call_a_explicit")).toContain(
        "Repo A explicit verified.",
      );
      expect(functionCallOutputText(parentARequests[3], "call_a_cross")).toContain(
        "outside the allowed workspace",
      );
      expect(functionCallOutputText(parentBRequests[1], "call_b_implicit")).toContain(
        "Repo B implicit verified.",
      );

      const records = listSessionRecords(codexHome);
      expect(records).toHaveLength(2);
      const recordA = records.find((r) => r.cwd === realpathSync(repoA));
      const recordB = records.find((r) => r.cwd === realpathSync(repoB));
      expect(recordA).toBeDefined();
      expect(recordB).toBeDefined();
      if (recordA === undefined || recordB === undefined) {
        throw new Error("expected distinct session records for repo A and repo B");
      }
      expect(recordA.session_id).not.toBe(recordB.session_id);
      expect(recordA.codex_pid).not.toBe(recordB.codex_pid);
      expect(existsSync(join(codexHome, "subzero", "active-workdir.json"))).toBe(false);

      const relA = relations.get("A");
      const relB = relations.get("B");
      expect(relA?.codexPid).toBe(recordA.codex_pid);
      expect(relA?.mcpAncestors).toContain(recordA.codex_pid);
      expect(relA?.mcpAncestors).not.toContain(recordB.codex_pid);
      expect(relB?.codexPid).toBe(recordB.codex_pid);
      expect(relB?.mcpAncestors).toContain(recordB.codex_pid);
      expect(relB?.mcpAncestors).not.toContain(recordA.codex_pid);
      expect(recordA.codex_pid === runA.pid || relA?.codexPpid === runA.pid).toBe(true);
      expect(recordB.codex_pid === runB.pid || relB?.codexPpid === runB.pid).toBe(true);
    } finally {
      await mock.close();
    }
  }, 60_000);
});
