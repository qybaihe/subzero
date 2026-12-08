import { describe, expect, it } from "vitest";
import { BASH_TOOL_SCHEMA, SUBZERO_SYSTEM_PROMPT, renderSystemPrompt } from "../src/index.js";

describe("SUBZERO_SYSTEM_PROMPT", () => {
  it("is a ~200 word descriptive prompt with the subagent handoff contract and no workflow rules", () => {
    const words = SUBZERO_SYSTEM_PROMPT.split(/\s+/).filter((word) => word.length > 0);
    expect(words.length).toBeGreaterThanOrEqual(170);
    expect(words.length).toBeLessThanOrEqual(235);
    expect(SUBZERO_SYSTEM_PROMPT).toContain("{transcript_path}");
    expect(SUBZERO_SYSTEM_PROMPT).toContain("reply without calling a tool");
    expect(SUBZERO_SYSTEM_PROMPT).toContain("verify any requested files on disk are complete");
    expect(SUBZERO_SYSTEM_PROMPT).toContain("what was produced and where");
    expect(SUBZERO_SYSTEM_PROMPT.toLowerCase()).not.toContain("always run");
    expect(SUBZERO_SYSTEM_PROMPT.toLowerCase()).not.toContain("step 1");
  });

  it("renders the concrete transcript path", () => {
    const rendered = renderSystemPrompt("/tmp/session/transcript.json");
    expect(rendered).toContain("/tmp/session/transcript.json");
    expect(rendered).not.toContain("{transcript_path}");
  });
});

describe("BASH_TOOL_SCHEMA", () => {
  it("exposes a single bash function tool with command, timeout_s (1..86400), and description", () => {
    expect(BASH_TOOL_SCHEMA.type).toBe("function");
    expect(BASH_TOOL_SCHEMA.name).toBe("bash");
    expect(BASH_TOOL_SCHEMA.parameters.required).toEqual(["command", "description"]);
    expect(BASH_TOOL_SCHEMA.parameters.additionalProperties).toBe(false);
    expect(BASH_TOOL_SCHEMA.parameters.properties.timeout_s.minimum).toBe(1);
    expect(BASH_TOOL_SCHEMA.parameters.properties.timeout_s.maximum).toBe(86400);
    expect(BASH_TOOL_SCHEMA.parameters.properties.timeout_s.type).toBe("integer");
  });
});
