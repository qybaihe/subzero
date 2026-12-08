const REDIRECT_REASON =
  "Native subagent calls are redirected by Subzero (SUBZERO_REDIRECT_NATIVE=1). Delegate this task with mcp__subzero__delegate({ task | tasks, workdir?, model?, isolation?, max_turns?, max_cost_usd?, max_duration_s? }) using a self-contained task brief; pass the current workspace's absolute path as workdir when known (optional once the SessionStart hook has recorded it).";

function isNativeSubagentTool(toolName) {
  if (typeof toolName !== "string") {
    return false;
  }
  if (toolName === "spawn_agent" || toolName === "Agent") {
    return true;
  }
  const segments = toolName.split(/[./]/);
  return segments.at(-1) === "spawn_agent";
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  if (process.env.SUBZERO_REDIRECT_NATIVE !== "1") {
    return;
  }
  let payload;
  try {
    payload = JSON.parse(await readStdin());
  } catch {
    return;
  }
  if (payload === null || typeof payload !== "object" || !isNativeSubagentTool(payload.tool_name)) {
    return;
  }
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: REDIRECT_REASON,
      },
    }),
  );
}

await main();
