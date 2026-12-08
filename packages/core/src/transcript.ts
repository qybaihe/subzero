import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseTranscriptJson, TranscriptParseError } from "./schema.js";
import type { TranscriptItem } from "./schema.js";

export const TRANSCRIPT_FILE_NAME = "transcript.json";
export const LAST_GOOD_FILE_NAME = "transcript.last_good.json";
export const OUTPUTS_DIR_NAME = "log/outputs";
export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

export const HOW_TO_EDIT_TRANSCRIPT = [
  'Edit "items" to remove, shorten, or reorganize context. Valid edits apply on the next model call; items produced in the current turn are appended after your edit.',
  'Each item is one of:',
  '{"type":"message","role":"user"|"assistant","content":string|ContentPart[]}',
  '{"type":"tool_call","callId":string,"name":"bash","arguments":string}',
  '{"type":"tool_result","callId":string,"output":string}',
  'ContentPart is {"type":"text","text":string} or {"type":"image","mimeType":"image/png"|"image/jpeg"|"image/gif"|"image/webp","dataBase64":string}.',
  "Every tool_call must have a matching tool_result with the same callId before the next message, and callIds must be unique. Invalid JSON or broken tool pairs are rejected and the previous transcript is kept.",
].join(" ");

export type TranscriptPairingResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: string };

export function validateTranscriptPairs(items: readonly TranscriptItem[]): TranscriptPairingResult {
  const seenCallIds = new Set<string>();
  const resolvedCallIds = new Set<string>();
  const pending = new Map<string, number>();

  for (const [index, item] of items.entries()) {
    switch (item.type) {
      case "message":
        if (pending.size > 0) {
          const first = pending.entries().next();
          if (!first.done) {
            const [callId, callIndex] = first.value;
            return {
              valid: false,
              reason: `tool_call "${callId}" at index ${callIndex} has no matching tool_result before ${item.role} message at index ${index}`,
            };
          }
        }
        break;
      case "tool_call":
        if (seenCallIds.has(item.callId)) {
          return { valid: false, reason: `duplicate tool_call callId "${item.callId}" at index ${index}` };
        }
        seenCallIds.add(item.callId);
        pending.set(item.callId, index);
        break;
      case "tool_result": {
        const callIndex = pending.get(item.callId);
        if (callIndex === undefined) {
          return resolvedCallIds.has(item.callId)
            ? { valid: false, reason: `duplicate tool_result callId "${item.callId}" at index ${index}` }
            : { valid: false, reason: `orphan tool_result "${item.callId}" at index ${index} has no preceding tool_call` };
        }
        pending.delete(item.callId);
        resolvedCallIds.add(item.callId);
        break;
      }
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }

  const open = pending.entries().next();
  if (!open.done) {
    const [callId, callIndex] = open.value;
    return { valid: false, reason: `tool_call "${callId}" at index ${callIndex} has no matching tool_result` };
  }
  return { valid: true };
}

export function repairToolPairs(items: readonly TranscriptItem[], output: string): TranscriptItem[] {
  const repaired: TranscriptItem[] = [];
  const pending = new Set<string>();
  for (const item of items) {
    switch (item.type) {
      case "message":
        repaired.push(item);
        break;
      case "tool_call":
        pending.add(item.callId);
        repaired.push(item);
        break;
      case "tool_result":
        pending.delete(item.callId);
        repaired.push(item);
        break;
      default: {
        const _exhaustive: never = item;
        return _exhaustive;
      }
    }
  }
  for (const callId of pending) {
    repaired.push({ type: "tool_result", callId, output });
  }
  return repaired;
}

export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function serializeTranscript(items: readonly TranscriptItem[]): string {
  return `${JSON.stringify({ how_to_edit: HOW_TO_EDIT_TRANSCRIPT, items }, null, 2)}\n`;
}

export function transcriptPathFor(sessionDir: string): string {
  return join(sessionDir, TRANSCRIPT_FILE_NAME);
}

export function lastGoodPathFor(sessionDir: string): string {
  return join(sessionDir, ".state", LAST_GOOD_FILE_NAME);
}

let tempFileCounter = 0;

export function writeFileAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  tempFileCounter += 1;
  const tempPath = `${path}.${process.pid}.${tempFileCounter}.tmp`;
  try {
    writeFileSync(tempPath, content, "utf8");
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function hasFsCode(error: unknown, codes: readonly string[]): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    codes.includes(error.code)
  );
}

function sessionMtimeMs(sessionDir: string): number | undefined {
  const transcriptPath = join(sessionDir, TRANSCRIPT_FILE_NAME);
  try {
    const stat = statSync(transcriptPath);
    if (stat.isFile()) {
      return stat.mtimeMs;
    }
  } catch (error) {
    if (!hasFsCode(error, ["ENOENT", "ENOTDIR", "EACCES"])) {
      throw error;
    }
  }
  try {
    statSync(join(sessionDir, ".state"));
    return statSync(sessionDir).mtimeMs;
  } catch (error) {
    if (hasFsCode(error, ["ENOENT", "ENOTDIR", "EACCES"])) {
      return undefined;
    }
    throw error;
  }
}

export function pruneStaleSessions(
  sessionsRoot: string,
  options: {
    readonly maxAgeMs?: number;
    readonly nowMs?: number;
    readonly excludeNames?: ReadonlySet<string>;
  } = {},
): number {
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_SESSION_TTL_MS;
  const cutoffMs = (options.nowMs ?? Date.now()) - maxAgeMs;
  let entries: Dirent[];
  try {
    entries = readdirSync(sessionsRoot, { withFileTypes: true });
  } catch (error) {
    if (hasFsCode(error, ["ENOENT", "ENOTDIR", "EACCES"])) {
      return 0;
    }
    throw error;
  }

  let removed = 0;
  for (const entry of entries) {
    if (options.excludeNames?.has(entry.name) || (!entry.isDirectory() && !entry.isSymbolicLink())) {
      continue;
    }
    const dirPath = join(sessionsRoot, entry.name);
    try {
      const stat = lstatSync(dirPath);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        continue;
      }
      const mtimeMs = sessionMtimeMs(dirPath);
      if (mtimeMs === undefined || mtimeMs >= cutoffMs) {
        continue;
      }
      rmSync(dirPath, { recursive: true, force: true });
      removed += 1;
    } catch (error) {
      if (!hasFsCode(error, ["ENOENT", "ENOTDIR", "EACCES"])) {
        throw error;
      }
    }
  }
  return removed;
}

export type TranscriptEditCheck =
  | { readonly kind: "unchanged"; readonly items: TranscriptItem[] }
  | {
      readonly kind: "edited";
      readonly items: TranscriptItem[];
      readonly beforeItems: number;
      readonly afterItems: number;
      readonly editedItems: number;
      readonly tailItems: number;
    }
  | { readonly kind: "rejected"; readonly items: TranscriptItem[]; readonly reason: string };

export class FileTranscriptStore {
  readonly sessionDir: string;
  readonly transcriptPath: string;
  readonly lastGoodPath: string;
  readonly outputsDir: string;

  private savedSha256: string | undefined;
  private turnTailStart = 0;
  private unacceptedEdit = false;
  private rollbackSnapshot: TranscriptItem[] | undefined;

  constructor(sessionDir: string) {
    this.sessionDir = sessionDir;
    this.transcriptPath = transcriptPathFor(sessionDir);
    this.lastGoodPath = lastGoodPathFor(sessionDir);
    this.outputsDir = join(sessionDir, OUTPUTS_DIR_NAME);
  }

  hasUnacceptedEdit(): boolean {
    return this.unacceptedEdit;
  }

  save(items: readonly TranscriptItem[]): void {
    const raw = serializeTranscript(items);
    writeFileAtomic(this.transcriptPath, raw);
    this.savedSha256 = sha256Hex(raw);
    this.turnTailStart = items.length;
  }

  saveEditablePrefix(items: readonly TranscriptItem[]): void {
    const raw = serializeTranscript(items.slice(0, this.turnTailStart));
    writeFileAtomic(this.transcriptPath, raw);
    this.savedSha256 = sha256Hex(raw);
  }

  markAccepted(items: readonly TranscriptItem[]): void {
    writeFileAtomic(this.lastGoodPath, serializeTranscript(items));
    this.unacceptedEdit = false;
    this.rollbackSnapshot = undefined;
  }

  loadLastGood(): TranscriptItem[] | undefined {
    let raw: string;
    try {
      raw = readFileSync(this.lastGoodPath, "utf8");
    } catch (error) {
      if (isMissingFile(error)) {
        return undefined;
      }
      throw error;
    }
    try {
      return parseTranscriptJson(raw);
    } catch (error) {
      if (error instanceof TranscriptParseError) {
        return undefined;
      }
      throw error;
    }
  }

  restoreLastGood(note?: string): TranscriptItem[] | undefined {
    const base = this.rollbackSnapshot ?? this.loadLastGood();
    if (base === undefined) {
      return undefined;
    }
    const restored: TranscriptItem[] =
      note === undefined ? [...base] : [...base, { type: "message", role: "user", content: note }];
    this.unacceptedEdit = false;
    this.rollbackSnapshot = undefined;
    this.save(restored);
    return restored;
  }

  checkForEdit(currentItems: readonly TranscriptItem[]): TranscriptEditCheck {
    let raw: string;
    try {
      raw = readFileSync(this.transcriptPath, "utf8");
    } catch (error) {
      if (isMissingFile(error)) {
        return { kind: "unchanged", items: [...currentItems] };
      }
      throw error;
    }
    const sha = sha256Hex(raw);
    if (sha === this.savedSha256) {
      return { kind: "unchanged", items: [...currentItems] };
    }
    this.savedSha256 = sha;

    let editedItems: TranscriptItem[];
    try {
      editedItems = parseTranscriptJson(raw);
    } catch (error) {
      const reason = error instanceof TranscriptParseError ? error.message : String(error);
      return { kind: "rejected", items: [...currentItems], reason };
    }

    const prefixCheck = validateTranscriptPairs(editedItems);
    if (!prefixCheck.valid) {
      return { kind: "rejected", items: [...currentItems], reason: prefixCheck.reason };
    }

    const tail = currentItems.slice(this.turnTailStart);
    const nextItems = [...editedItems, ...tail];
    const combinedCheck = validateTranscriptPairs(
      repairToolPairs(nextItems, "[harness] pending tool call"),
    );
    if (!combinedCheck.valid) {
      return {
        kind: "rejected",
        items: [...currentItems],
        reason: `edited transcript conflicts with current-turn items: ${combinedCheck.reason}`,
      };
    }

    const beforeItems = currentItems.length;
    this.turnTailStart = editedItems.length;
    if (!this.unacceptedEdit) {
      this.rollbackSnapshot = repairToolPairs(
        currentItems,
        "[harness] no result: the transcript was rolled back before this tool call completed",
      );
    }
    this.unacceptedEdit = true;
    return {
      kind: "edited",
      items: nextItems,
      beforeItems,
      afterItems: nextItems.length,
      editedItems: editedItems.length,
      tailItems: tail.length,
    };
  }

  saveToolOutput(turn: number, callIndex: number, command: string, output: string): string {
    const path = join(this.outputsDir, `t${String(turn).padStart(3, "0")}_c${callIndex}.txt`);
    writeFileAtomic(path, `$ ${command}\n${output}`);
    return path;
  }
}
