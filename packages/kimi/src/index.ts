import { readFileSync } from "node:fs";
import {
  AgentFrontmatterSchema,
  InstalledPluginsFileSchema,
  KimiPluginManifestSchema,
  McpJsonFileSchema,
  SkillFrontmatterSchema,
} from "./manifest.js";
import type {
  AgentFrontmatter,
  InstalledPluginsFile,
  KimiPluginManifest,
  McpJsonFile,
  SkillFrontmatter,
} from "./manifest.js";

export * from "./manifest.js";

function parseJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${label} is not valid JSON`, { cause: error });
  }
}

export function parseKimiPluginManifest(raw: string): KimiPluginManifest {
  return KimiPluginManifestSchema.parse(parseJson(raw, "kimi.plugin.json"));
}

export function parseMcpJsonFile(raw: string): McpJsonFile {
  return McpJsonFileSchema.parse(parseJson(raw, "mcp.json"));
}

export function parseInstalledPluginsFile(raw: string): InstalledPluginsFile {
  return InstalledPluginsFileSchema.parse(parseJson(raw, "installed.json"));
}

function parseFlatYaml(yamlBlock: string): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  let currentListKey: string | undefined;
  for (const rawLine of yamlBlock.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    if (line.startsWith("- ") && currentListKey !== undefined) {
      const existing = fields[currentListKey];
      const list = Array.isArray(existing) ? existing : [];
      list.push(line.slice(2).trim().replace(/^["']|["']$/g, ""));
      fields[currentListKey] = list;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) {
      continue;
    }
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (value.length === 0) {
      currentListKey = key;
      fields[key] = [];
    } else {
      currentListKey = undefined;
      if (value === "true" || value === "false") {
        fields[key] = value === "true";
      } else {
        fields[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  }
  return fields;
}

export function parseAgentFrontmatter(yamlBlock: string): AgentFrontmatter {
  return AgentFrontmatterSchema.parse(parseFlatYaml(yamlBlock));
}

export function parseSkillFrontmatter(yamlBlock: string): SkillFrontmatter {
  return SkillFrontmatterSchema.parse(parseFlatYaml(yamlBlock));
}

export function loadPluginManifest(path: string): KimiPluginManifest {
  return parseKimiPluginManifest(readFileSync(path, "utf8"));
}
