import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ValidationError } from "@deepseek-ai/cordis";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import * as dshPlugin from "../src/index.js";
import { Config } from "../src/index.js";
import { createTestHarness } from "./helpers.js";
import type { TestHarness } from "./helpers.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

describe("@subzero/dsh plugin", () => {
  let harness: TestHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  it("declares bundle exports, display metadata, and icon within size limits", () => {
    const manifest = z
      .object({
        name: z.literal("@subzero/dsh"),
        version: z.literal("0.2.0"),
        type: z.literal("module"),
        dsh: z.object({ bundle: z.object({ patch: z.literal("./cordis.patch.yml") }) }),
        exports: z.record(z.string(), z.unknown()),
        files: z.array(z.string()),
      })
      .parse(JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")));

    expect(manifest.exports["./locale/*.json"]).toBe("./locale/*.json");
    expect(manifest.exports["./icon"]).toBe("./icon.svg");
    for (const entry of ["dist", "cordis.patch.yml", "locale", "docs", "icon.svg"]) {
      expect(manifest.files).toContain(entry);
    }

    const en = z
      .object({ meta: z.object({ title: z.string(), description: z.string(), detail: z.literal("docs/DETAIL.md") }) })
      .parse(JSON.parse(readFileSync(join(packageRoot, "locale/en.json"), "utf8")));
    const zh = z
      .object({ meta: z.object({ title: z.string(), description: z.string(), detail: z.literal("docs/DETAIL.zh.md") }) })
      .parse(JSON.parse(readFileSync(join(packageRoot, "locale/zh.json"), "utf8")));
    expect(en.meta.title).toBe("Subzero");
    expect(zh.meta.title).toBe("Subzero");
    expect(statSync(join(packageRoot, en.meta.detail)).size).toBeLessThan(1024 * 1024);
    expect(statSync(join(packageRoot, zh.meta.detail)).size).toBeLessThan(1024 * 1024);
    expect(statSync(join(packageRoot, "docs/preview.svg")).size).toBeLessThan(256 * 1024);
    expect(statSync(join(packageRoot, "docs/preview-zh.svg")).size).toBeLessThan(256 * 1024);
    const iconStat = statSync(join(packageRoot, "icon.svg"));
    expect(iconStat.size).toBeGreaterThan(0);
    expect(iconStat.size).toBeLessThan(256 * 1024);
    const icon = readFileSync(join(packageRoot, "icon.svg"), "utf8");
    expect(icon).toContain('viewBox="0 0 36 36"');
    expect(icon).not.toMatch(/<script|<style|<text|foreignObject|onload=/);
  });

  it("declares subzero provider and tool-subagent-subzero rows without overriding preset-standard", () => {
    const patch = readFileSync(join(packageRoot, "cordis.patch.yml"), "utf8");
    expect(patch).toContain("id: subzero");
    expect(patch).toContain("name: '@subzero/dsh'");
    expect(patch).toContain("id: tool-subagent-subzero");
    expect(patch).toContain("name: '@deepseek-ai/dsh-tool-subagent'");
    expect(patch).toContain("provider: subzero");
    expect(patch).toContain("toolName: subagent_freehand");
    expect(patch).toContain("maxDepth: 'provider-managed'");
    expect(patch).toContain("modelSelection: true");
    expect(patch).not.toContain("preset-standard");
  });

  it("registers the subzero provider inside ctx.effect and unregisters it on fiber disposal", async () => {
    harness = await createTestHarness();
    const removed: string[] = [];
    harness.ctx.on("subagent/provider-removed", (name) => {
      removed.push(name);
    });

    const fiber = harness.ctx.plugin(dshPlugin, { meter: false });
    await fiber;

    const provider = harness.subagents.getProvider("subzero");
    expect(provider).toBeDefined();
    expect(provider?.name).toBe("subzero");
    expect(provider?.inheritsParentContext).toBe(false);
    expect(provider?.capabilities).toEqual({
      agentOptions: true,
      agentPreset: false,
      outputSchema: false,
      depthLimit: false,
    });
    expect(harness.subagents.resolveMaxDepth("provider-managed")).toBeUndefined();

    await fiber.dispose();
    expect(harness.subagents.getProvider("subzero")).toBeUndefined();
    expect(removed).toEqual(["subzero"]);
  });

  it("supports HMR re-registration after disposal", async () => {
    harness = await createTestHarness();
    const first = harness.ctx.plugin(dshPlugin, {});
    await first;
    await first.dispose();

    const second = harness.ctx.plugin(dshPlugin, {});
    await second;
    expect(harness.subagents.getProvider("subzero")).toBeDefined();
    await second.dispose();
    expect(harness.subagents.getProvider("subzero")).toBeUndefined();
  });

  it("validates plugin config through Cordis Standard Schema", async () => {
    harness = await createTestHarness();
    expect(Config.parse({})).toEqual({ providerName: "subzero", fallbackProvider: "spawn", meter: true });

    const invalid = harness.ctx.plugin(dshPlugin, { defaultTimeoutS: 0 });
    await expect(invalid).rejects.toBeInstanceOf(ValidationError);
    expect(harness.subagents.getProvider("subzero")).toBeUndefined();
  });
});
