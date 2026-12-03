import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

const MAX_STDIN_BYTES = 65_536;

async function readStdin() {
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > MAX_STDIN_BYTES) {
      return undefined;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function resolveStateDir() {
  const configured = process.env.CODEX_HOME?.trim();
  const codexHome = configured !== undefined && configured.length > 0 ? configured : join(homedir(), ".codex");
  return join(codexHome, "subzero");
}

function writeActiveWorkdir(stateDir, record) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") {
    chmodSync(stateDir, 0o700);
  }
  const targetPath = join(stateDir, "active-workdir.json");
  const tempPath = join(stateDir, `.active-workdir.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  let renamed = false;
  try {
    writeFileSync(tempPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    renameSync(tempPath, targetPath);
    renamed = true;
  } finally {
    if (!renamed) {
      rmSync(tempPath, { force: true });
    }
  }
}

async function main() {
  const raw = await readStdin();
  if (raw === undefined) {
    return;
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }
  if (payload === null || typeof payload !== "object" || typeof payload.cwd !== "string") {
    return;
  }
  const rawCwd = payload.cwd.trim();
  if (rawCwd.length === 0 || !isAbsolute(rawCwd)) {
    return;
  }
  const cwd = realpathSync(rawCwd);
  if (!statSync(cwd).isDirectory()) {
    return;
  }
  writeActiveWorkdir(resolveStateDir(), {
    session_id: typeof payload.session_id === "string" ? payload.session_id : "",
    cwd,
    updated_at: new Date().toISOString(),
  });
}

try {
  await main();
} catch (error) {
  if (process.env.SUBZERO_DEBUG === "1") {
    process.stderr.write(`subzero session-start hook skipped: ${String(error)}\n`);
  }
}
