import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_PARALLEL_TASKS, SubagentParamsError, parseSubagentRequest } from "../src/schema.js";

describe("parseSubagentRequest", () => {
  const defaultCwd = "/workspace/project";

  it("parses single-task delegation and resolves relative cwd", () => {
    const request = parseSubagentRequest(
      {
        description: "Fix failing test",
        prompt: "Run the tests and fix the failure.",
        name: "fixer",
        cwd: "packages/core",
        model: "anthropic/claude-opus-5-5",
        thinking: "high",
      },
      { defaultCwd },
    );

    expect(request).toEqual({
      mode: "single",
      task: {
        description: "Fix failing test",
        prompt: "Run the tests and fix the failure.",
        name: "fixer",
        cwd: resolve(defaultCwd, "packages/core"),
        model: "anthropic/claude-opus-5-5",
        thinking: "high",
      },
    });
  });

  it("applies top-level cwd, model, and thinking defaults to parallel tasks with per-task overrides", () => {
    const request = parseSubagentRequest(
      {
        cwd: "packages",
        model: "openai/gpt-6-astra",
        thinking: "low",
        tasks: [
          { description: "Task A", prompt: "Do A" },
          { description: "Task B", prompt: "Do B", cwd: "core", model: "google/gemini-4-argon", thinking: "off" },
        ],
      },
      { defaultCwd },
    );

    expect(request.mode).toBe("parallel");
    if (request.mode !== "parallel") {
      throw new Error("expected parallel request");
    }
    expect(request.tasks).toHaveLength(2);
    expect(request.tasks[0]).toEqual({
      description: "Task A",
      prompt: "Do A",
      cwd: resolve(defaultCwd, "packages"),
      model: "openai/gpt-6-astra",
      thinking: "low",
    });
    expect(request.tasks[1]).toEqual({
      description: "Task B",
      prompt: "Do B",
      cwd: resolve(defaultCwd, "packages/core"),
      model: "google/gemini-4-argon",
      thinking: "off",
    });
  });

  it("parses maxDurationS and isolation in single mode", () => {
    const request = parseSubagentRequest(
      {
        description: "Isolated fix",
        prompt: "Fix in a worktree.",
        maxDurationS: 120,
        isolation: "worktree",
      },
      { defaultCwd },
    );

    expect(request).toEqual({
      mode: "single",
      task: {
        description: "Isolated fix",
        prompt: "Fix in a worktree.",
        cwd: defaultCwd,
        maxDurationS: 120,
        isolation: "worktree",
      },
    });
  });

  it("inherits top-level maxDurationS and isolation in parallel mode with per-task overrides", () => {
    const request = parseSubagentRequest(
      {
        maxDurationS: 300,
        isolation: "worktree",
        tasks: [
          { description: "Inherit", prompt: "A" },
          { description: "Override", prompt: "B", maxDurationS: 30, isolation: "shared" },
        ],
      },
      { defaultCwd },
    );

    expect(request.mode).toBe("parallel");
    if (request.mode !== "parallel") {
      throw new Error("expected parallel request");
    }
    expect(request.tasks[0]).toMatchObject({ maxDurationS: 300, isolation: "worktree" });
    expect(request.tasks[1]).toMatchObject({ maxDurationS: 30, isolation: "shared" });
  });

  it("rejects out-of-range maxDurationS and unknown isolation modes", () => {
    for (const maxDurationS of [0, 86401, 1.5]) {
      expect(() =>
        parseSubagentRequest({ description: "bad", prompt: "work", maxDurationS }, { defaultCwd }),
      ).toThrow(SubagentParamsError);
      expect(() =>
        parseSubagentRequest(
          { tasks: [{ description: "bad", prompt: "work", maxDurationS }] },
          { defaultCwd },
        ),
      ).toThrow(SubagentParamsError);
    }
    expect(() =>
      parseSubagentRequest({ description: "bad", prompt: "work", isolation: "container" }, { defaultCwd }),
    ).toThrow(SubagentParamsError);
  });

  it("accepts max_duration_s as an alias and rejects supplying both duration keys", () => {
    const single = parseSubagentRequest(
      { description: "Alias", prompt: "Work", max_duration_s: 45 },
      { defaultCwd },
    );
    if (single.mode !== "single") {
      throw new Error("expected single request");
    }
    expect(single.task.maxDurationS).toBe(45);
    expect(() =>
      parseSubagentRequest(
        { description: "Both", prompt: "Work", maxDurationS: 30, max_duration_s: 45 },
        { defaultCwd },
      ),
    ).toThrow(SubagentParamsError);
    expect(() =>
      parseSubagentRequest(
        { tasks: [{ description: "Both", prompt: "Work", maxDurationS: 30, max_duration_s: 45 }] },
        { defaultCwd },
      ),
    ).toThrow(SubagentParamsError);
  });

  it("rejects supplying both prompt and tasks", () => {
    expect(() =>
      parseSubagentRequest(
        {
          description: "both",
          prompt: "single",
          tasks: [{ description: "a", prompt: "b" }],
        },
        { defaultCwd },
      ),
    ).toThrow(SubagentParamsError);
  });

  it("rejects empty input and single-task mode without description", () => {
    expect(() => parseSubagentRequest({}, { defaultCwd })).toThrow(SubagentParamsError);
    expect(() => parseSubagentRequest({ prompt: "missing description" }, { defaultCwd })).toThrow(
      /"description" is required/,
    );
  });

  it(`rejects empty tasks, more than ${MAX_PARALLEL_TASKS} tasks, and invalid thinking levels`, () => {
    expect(() => parseSubagentRequest({ tasks: [] }, { defaultCwd })).toThrow(SubagentParamsError);
    const tooMany = Array.from({ length: MAX_PARALLEL_TASKS + 1 }, (_, index) => ({
      description: `task ${index}`,
      prompt: "work",
    }));
    expect(() => parseSubagentRequest({ tasks: tooMany }, { defaultCwd })).toThrow(SubagentParamsError);
    expect(() =>
      parseSubagentRequest({ description: "bad", prompt: "work", thinking: "turbo" }, { defaultCwd }),
    ).toThrow(SubagentParamsError);
  });
});
