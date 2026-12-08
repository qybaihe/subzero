import { getMarkdownTheme, type Theme, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text, type Component } from "@earendil-works/pi-tui";
import { z } from "zod";
import {
  SubagentToolDetailsSchema,
  aggregateLiveUsage,
  fallbackMeterLine,
  isFailedStatus,
  parseMeterSummary,
  type ChildProgress,
  type ChildProgressState,
  type MeterSummary,
  type SubagentToolDetails,
} from "./runner.js";
import type { SubagentToolParameters } from "./schema.js";

type SubagentToolDefinition = ToolDefinition<typeof SubagentToolParameters, SubagentToolDetails>;
export type SubagentRenderCall = NonNullable<SubagentToolDefinition["renderCall"]>;
export type SubagentRenderResult = NonNullable<SubagentToolDefinition["renderResult"]>;

type RenderContext = Parameters<SubagentRenderCall>[2];
type ToolResult = Parameters<SubagentRenderResult>[0];

const CALL_TASK_PREVIEW_LIMIT = 3;
const SINGLE_PROMPT_PREVIEW_CHARS = 88;
const PARALLEL_PROMPT_PREVIEW_CHARS = 52;

const RenderTaskArgsSchema = z.object({
  description: z.string().optional(),
  prompt: z.string().optional(),
  name: z.string().optional(),
  model: z.string().optional(),
});

const RenderCallArgsSchema = z.object({
  description: z.string().optional(),
  prompt: z.string().optional(),
  name: z.string().optional(),
  model: z.string().optional(),
  tasks: z.array(RenderTaskArgsSchema).optional(),
});

type RenderCallArgs = z.infer<typeof RenderCallArgsSchema>;

const TERMINAL_SEQUENCE_PATTERN =
  /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\|$)|\u009d[^\u0007\u009c\u001b]*(?:\u0007|\u009c|\u001b\\|$)|\u001b[P^_X][^\u001b]*(?:\u001b\\|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[@-~]|[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

const PARALLEL_HEADER_PATTERN =
  /^### \[[^\]\n]+\] (?:completed|aborted|max_turns|max_cost|max_duration|refusal|error|bypassed_policy) \([^\n)]*\)[ \t]*$/gm;

export function sanitizeTerminalText(raw: string): string {
  return raw.replace(TERMINAL_SEQUENCE_PATTERN, "");
}

export function formatCompactTokens(count: number): string {
  if (count < 1000) {
    return Math.round(count).toString();
  }
  if (count < 10_000) {
    return `${(count / 1000).toFixed(1)}k`;
  }
  if (count < 1_000_000) {
    return `${Math.round(count / 1000)}k`;
  }
  return `${(count / 1_000_000).toFixed(1)}M`;
}

function collapseWhitespace(raw: string): string {
  return sanitizeTerminalText(raw).replace(/\s+/g, " ").trim();
}

function singleLinePreview(raw: string, maxChars: number): string {
  const collapsed = collapseWhitespace(raw);
  const points = Array.from(collapsed);
  if (points.length <= maxChars) {
    return collapsed;
  }
  const limit = Math.max(1, maxChars - 3);
  const windowPoints = points.slice(0, limit);
  const lastSpace = windowPoints.lastIndexOf(" ");
  const stemPoints = lastSpace >= Math.floor(limit / 2) ? windowPoints.slice(0, lastSpace) : windowPoints;
  return `${stemPoints.join("").trimEnd()}...`;
}

function upsertText(context: RenderContext, content: string): Text {
  const component = context.lastComponent instanceof Text ? context.lastComponent : new Text("", 0, 0);
  component.setText(content);
  return component;
}

export function createSubagentRenderCall(toolName: string): SubagentRenderCall {
  return (rawArgs, theme, context) => {
    const parsed = RenderCallArgsSchema.safeParse(rawArgs);
    const title = theme.fg("toolTitle", theme.bold(`${toolName} `));
    if (!parsed.success) {
      return upsertText(context, `${title}${theme.fg("muted", "...")}`);
    }
    const args = parsed.data;
    const tasks = args.tasks;
    if (tasks !== undefined && tasks.length > 0) {
      const lines = [`${title}${theme.fg("accent", `parallel (${tasks.length} tasks)`)}`];
      for (const [index, task] of tasks.slice(0, CALL_TASK_PREVIEW_LIMIT).entries()) {
        const label =
          (task.description === undefined ? "" : collapseWhitespace(task.description)) ||
          (task.name === undefined ? "" : collapseWhitespace(task.name)) ||
          `task ${index + 1}`;
        const promptPreview = task.prompt === undefined ? "" : singleLinePreview(task.prompt, PARALLEL_PROMPT_PREVIEW_CHARS);
        const modelNote =
          task.model === undefined ? "" : theme.fg("muted", ` [${sanitizeTerminalText(task.model)}]`);
        const previewNote = promptPreview.length > 0 ? theme.fg("dim", ` ${promptPreview}`) : "";
        lines.push(`  ${theme.fg("muted", `${index + 1}.`)} ${theme.fg("accent", label)}${modelNote}${previewNote}`);
      }
      if (tasks.length > CALL_TASK_PREVIEW_LIMIT) {
        lines.push(`  ${theme.fg("muted", `... +${tasks.length - CALL_TASK_PREVIEW_LIMIT} more`)}`);
      }
      return upsertText(context, lines.join("\n"));
    }

    const description =
      args.description === undefined ? "..." : collapseWhitespace(args.description) || "...";
    const modelNote = args.model === undefined ? "" : theme.fg("muted", ` [${sanitizeTerminalText(args.model)}]`);
    const lines = [`${title}${theme.fg("accent", description)}${modelNote}`];
    const promptPreview = args.prompt === undefined ? "" : singleLinePreview(args.prompt, SINGLE_PROMPT_PREVIEW_CHARS);
    if (promptPreview.length > 0) {
      lines.push(`  ${theme.fg("dim", promptPreview)}`);
    }
    return upsertText(context, lines.join("\n"));
  };
}

function statusGlyph(state: ChildProgressState, theme: Theme): string {
  switch (state) {
    case "completed":
      return theme.fg("success", "✓");
    case "pending":
    case "running":
      return theme.fg("warning", "…");
    case "aborted":
    case "max_turns":
    case "max_cost":
    case "max_duration":
    case "refusal":
    case "error":
    case "bypassed_policy":
      return theme.fg("error", "✗");
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

function stateBadge(state: ChildProgressState, theme: Theme): string {
  switch (state) {
    case "completed":
      return theme.fg("success", "[completed]");
    case "pending":
    case "running":
      return theme.fg("warning", `[${state}]`);
    case "aborted":
    case "max_turns":
    case "max_cost":
    case "max_duration":
    case "refusal":
    case "error":
    case "bypassed_policy":
      return theme.fg("error", `[${state}]`);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

function formatMeterStats(summary: MeterSummary): string {
  const parts = [
    `turn ${summary.turn}`,
    `in ${formatCompactTokens(summary.inputTokens)}`,
    `out ${formatCompactTokens(summary.outputTokens)}`,
  ];
  if (summary.costUsd !== undefined) {
    parts.push(`$${summary.costUsd.toFixed(4)}`);
  }
  return parts.join(" · ");
}

function formatChildActivity(child: ChildProgress, theme: Theme): string {
  if (isFailedStatus(child.state)) {
    return ` ${theme.fg("error", `· ${child.state}`)}`;
  }
  const activity = child.activity.trim().length > 0 ? singleLinePreview(child.activity, 72) : child.state;
  return ` ${theme.fg("muted", `· ${activity}`)}`;
}

export function formatTotalUsageFooter(details: SubagentToolDetails, isPartial: boolean): string | undefined {
  const source = isPartial
    ? aggregateLiveUsage(details.children, details.usage, details.usage.elapsedMs)
    : details.usage;
  const { inputTokens, cachedInputTokens, outputTokens, costUsd, turns, elapsedMs } = source;
  if (inputTokens === 0 && outputTokens === 0 && turns === 0 && (costUsd === undefined || costUsd === 0)) {
    return undefined;
  }
  const parts: string[] = [];
  const cachedNote = cachedInputTokens > 0 ? ` (cached ${formatCompactTokens(cachedInputTokens)})` : "";
  parts.push(`in ${formatCompactTokens(inputTokens)}${cachedNote}`);
  parts.push(`out ${formatCompactTokens(outputTokens)}`);
  if (turns > 0) {
    parts.push(`${turns} turn${turns === 1 ? "" : "s"}`);
  }
  if (!isPartial && elapsedMs > 0) {
    parts.push(`${(elapsedMs / 1000).toFixed(1)}s`);
  }
  const costPrefix = costUsd === undefined ? "" : `$${costUsd.toFixed(4)} · `;
  return `Total: ${costPrefix}${parts.join(" · ")}`;
}

function extractText(content: ToolResult["content"]): string {
  return sanitizeTerminalText(content.map((part) => (part.type === "text" ? part.text : "")).join(""));
}

function stripTrailingMeter(raw: string): string {
  const lines = raw.split("\n");
  const last = lines[lines.length - 1];
  if (last !== undefined && last.startsWith("[harness] ")) {
    lines.pop();
    while (lines[lines.length - 1] === "") {
      lines.pop();
    }
  }
  return lines.join("\n").trim();
}

export function extractChildHandoff(fullText: string, mode: "single" | "parallel", index: number): string | undefined {
  if (mode === "single") {
    const body = stripTrailingMeter(fullText);
    return body.length > 0 ? body : undefined;
  }
  const headers = [...fullText.matchAll(PARALLEL_HEADER_PATTERN)];
  const header = headers[index];
  if (header === undefined) {
    if (index !== 0 || headers.length > 0) {
      return undefined;
    }
    const withoutSummary = fullText.replace(/^Parallel: [^\n]*(?:\n+|$)/, "");
    const body = stripTrailingMeter(withoutSummary);
    return body.length > 0 ? body : undefined;
  }
  const bodyStart = header.index + header[0].length;
  const next = headers[index + 1];
  const bodyEnd = next === undefined ? fullText.length : next.index;
  const rawSection = fullText.slice(bodyStart, bodyEnd).trim();
  const section = next === undefined ? rawSection : rawSection.replace(/\n{2,}---$/, "").trimEnd();
  const body = stripTrailingMeter(section);
  return body.length > 0 ? body : undefined;
}

function promptForChild(
  child: ChildProgress,
  args: RenderCallArgs | undefined,
  mode: "single" | "parallel",
  index: number,
): string | undefined {
  const fromChild = child.prompt?.trim();
  if (fromChild !== undefined && fromChild.length > 0) {
    return sanitizeTerminalText(fromChild);
  }
  if (args === undefined) {
    return undefined;
  }
  if (mode === "single") {
    const single = args.prompt?.trim();
    return single === undefined || single.length === 0 ? undefined : sanitizeTerminalText(single);
  }
  const parallel = args.tasks?.[index]?.prompt?.trim();
  return parallel === undefined || parallel.length === 0 ? undefined : sanitizeTerminalText(parallel);
}

function parallelSummaryHeader(children: readonly ChildProgress[], theme: Theme): string {
  const total = children.length;
  const completed = children.filter((child) => child.state === "completed").length;
  const running = children.filter((child) => child.state === "running").length;
  const pending = children.filter((child) => child.state === "pending").length;
  const failed = total - completed - running - pending;
  const active = running + pending > 0;
  const glyph = active
    ? theme.fg("warning", "…")
    : failed > 0
      ? theme.fg(completed > 0 ? "warning" : "error", failed === total ? "✗" : "◐")
      : theme.fg("success", "✓");
  const status = active
    ? `${completed + failed}/${total} done, ${running} running, ${pending} pending`
    : `${completed}/${total} tasks`;
  return `${glyph} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`;
}

function renderCollapsed(details: SubagentToolDetails, isPartial: boolean, theme: Theme, context: RenderContext): Text {
  const lines = details.children.map((child) => {
    const meter = child.meterLine === undefined ? undefined : parseMeterSummary(child.meterLine);
    const stats = meter === undefined ? "" : `${theme.fg("muted", " · ")}${theme.fg("dim", formatMeterStats(meter))}`;
    const description = collapseWhitespace(child.description);
    return `${statusGlyph(child.state, theme)} ${theme.fg("accent", description)}${formatChildActivity(child, theme)}${stats}`;
  });
  const footer = formatTotalUsageFooter(details, isPartial);
  if (footer !== undefined) {
    lines.push(theme.fg("dim", footer));
  }
  if (!isPartial) {
    lines.push(theme.fg("muted", `(${context.keyHint("app.tools.expand", "to expand")})`));
  }
  return upsertText(context, lines.join("\n"));
}

function renderExpanded(
  details: SubagentToolDetails,
  fullText: string,
  args: RenderCallArgs | undefined,
  isPartial: boolean,
  theme: Theme,
): Component {
  const container = new Container();
  const mdTheme = getMarkdownTheme();
  if (details.mode === "parallel") {
    container.addChild(new Text(parallelSummaryHeader(details.children, theme), 0, 0));
  }

  details.children.forEach((child, index) => {
    if (details.mode === "parallel" || index > 0) {
      container.addChild(new Spacer(1));
    }
    const prefix = details.mode === "parallel" ? `${theme.fg("muted", "─── ")}` : "";
    const description = sanitizeTerminalText(child.description);
    const model = sanitizeTerminalText(child.model);
    const header = `${prefix}${statusGlyph(child.state, theme)} ${theme.fg("toolTitle", theme.bold(description))}${theme.fg("muted", ` (${model})`)} ${stateBadge(child.state, theme)}`;
    container.addChild(new Text(header, 0, 0));

    const prompt = promptForChild(child, args, details.mode, index);
    if (details.mode === "single") {
      container.addChild(new Spacer(1));
      container.addChild(new Text(theme.fg("muted", "─── Task ───"), 0, 0));
      container.addChild(new Text(theme.fg("dim", prompt ?? description), 0, 0));
      container.addChild(new Spacer(1));
      container.addChild(new Text(theme.fg("muted", isPartial ? "─── Activity ───" : "─── Output ───"), 0, 0));
    } else if (prompt !== undefined) {
      container.addChild(new Text(`${theme.fg("muted", "Task: ")}${theme.fg("dim", prompt)}`, 0, 0));
    }

    if (isPartial || child.state === "running" || child.state === "pending") {
      container.addChild(
        new Text(`${theme.fg("muted", "Activity: ")}${theme.fg("toolOutput", sanitizeTerminalText(child.activity))}`, 0, 0),
      );
    }

    if (!isPartial) {
      const handoff =
        child.handoff !== undefined
          ? sanitizeTerminalText(child.handoff)
          : extractChildHandoff(fullText, details.mode, index);
      if (handoff !== undefined) {
        if (details.mode === "parallel") {
          container.addChild(new Spacer(1));
        }
        if (isFailedStatus(child.state)) {
          container.addChild(new Text(theme.fg("error", handoff), 0, 0));
        } else {
          container.addChild(new Markdown(handoff, 0, 0, mdTheme));
        }
      } else if (details.mode === "single") {
        container.addChild(new Text(theme.fg("muted", "(no output)"), 0, 0));
      }
    }

    const meterLine =
      (child.meterLine === undefined ? undefined : sanitizeTerminalText(child.meterLine)) ??
      (details.mode === "single" && !isPartial ? fallbackMeterLine(model, details.usage) : undefined);
    if (meterLine !== undefined) {
      container.addChild(new Spacer(1));
      container.addChild(new Text(theme.fg("dim", meterLine), 0, 0));
    }
  });

  const footer = formatTotalUsageFooter(details, isPartial);
  if (footer !== undefined) {
    container.addChild(new Spacer(1));
    container.addChild(new Text(theme.fg("dim", footer), 0, 0));
  }
  return container;
}

export const renderSubagentResult: SubagentRenderResult = (result, { expanded, isPartial }, theme, context) => {
  const fullText = extractText(result.content);
  const parsed = SubagentToolDetailsSchema.safeParse(result.details);
  if (!parsed.success) {
    const fallback = fullText.trim().length > 0 ? theme.fg("toolOutput", fullText) : theme.fg("muted", "(no output)");
    return upsertText(context, fallback);
  }
  const details = parsed.data;
  if (details.children.length === 0) {
    const body = fullText.trim().length > 0 ? fullText : "(no output)";
    return upsertText(context, theme.fg(details.isError ? "error" : "toolOutput", body));
  }
  if (!expanded) {
    return renderCollapsed(details, isPartial, theme, context);
  }
  const parsedArgs = RenderCallArgsSchema.safeParse(context.args);
  return renderExpanded(details, fullText, parsedArgs.success ? parsedArgs.data : undefined, isPartial, theme);
};
