import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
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

const ActiveWorkdirSchema = z.object({
  session_id: z.string().min(1),
  cwd: z.string(),
  updated_at: z.string(),
});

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

  async function runCodexExec(options: {
    readonly codexHome: string;
    readonly projectDir: string;
    readonly parentBaseUrl: string;
    readonly subzeroBaseUrl: string;
    readonly trustHooks: boolean;
    readonly home: string;
  }): Promise<string> {
    const configPath = join(options.codexHome, "config.toml");
    const existingConfig = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
    writeFileSync(
      configPath,
      [
        'model = "gpt-5.1"',
        'model_provider = "subzero_e2e_mock"',
        "",
        "[model_providers.subzero_e2e_mock]",
        'name = "Subzero E2E Mock"',
        `base_url = "${options.parentBaseUrl}/parent/v1"`,
        'wire_api = "responses"',
        "",
        existingConfig,
      ].join("\n"),
    );
    const args = ["exec", "--skip-git-repo-check", "--json"];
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
        SUBZERO_API_BASE: `${options.subzeroBaseUrl}/subzero/v1`,
        SUBZERO_MODEL: "gpt-5.1",
        SUBZERO_CODEX_BIN: codexBin ?? "codex",
      },
      encoding: "utf8",
      timeout: 30_000,
    });
    running.child.stdin?.end();
    const { stdout } = await running;
    return stdout;
  }

  it("runs delegate without workdir inside the user project via SessionStart and real codex sandbox", async () => {
    const { root, codexHome, projectDir, installedPath } = await installIsolatedPlugin();
    writeFileSync(join(projectDir, "project-marker.txt"), "real-project-marker\n");
    const stateDir = join(codexHome, "subzero");
    const statePath = join(stateDir, "active-workdir.json");
    expect(existsSync(statePath)).toBe(false);

    const parentRequests: RecordedHttpRequest[] = [];
    const subzeroRequests: RecordedHttpRequest[] = [];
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
        return subzeroRequests.length === 1
          ? openAiBashReply("sub_bash_1", bashCommand)
          : openAiTextReply("Verified project cwd and marker.");
      }
      return { status: 404, body: { error: `unexpected path ${req.url}` } };
    });

    try {
      await runCodexExec({
        codexHome,
        projectDir,
        parentBaseUrl: mock.baseUrl,
        subzeroBaseUrl: mock.baseUrl,
        trustHooks: true,
        home: root,
      });

      expect(parentRequests).toHaveLength(2);
      expect(subzeroRequests).toHaveLength(2);

      const recorded = ActiveWorkdirSchema.parse(JSON.parse(readFileSync(statePath, "utf8")));
      expect(recorded.cwd).toBe(realpathSync(projectDir));
      expect(statSync(stateDir).mode & 0o777).toBe(0o700);
      expect(statSync(statePath).mode & 0o777).toBe(0o600);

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
    const statePath = join(codexHome, "subzero", "active-workdir.json");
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
        subzeroBaseUrl: mock.baseUrl,
        trustHooks: false,
        home: root,
      });

      expect(parentRequests).toHaveLength(2);
      expect(subzeroRequests).toHaveLength(0);
      expect(existsSync(statePath)).toBe(false);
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
});
