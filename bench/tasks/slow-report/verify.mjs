import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function fail(reason) {
  process.stdout.write(JSON.stringify({ passed: false, reason }) + '\n');
  process.exit(1);
}

function pass() {
  process.stdout.write(JSON.stringify({ passed: true }) + '\n');
  process.exit(0);
}

function readUtf8(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (err) {
    fail(`Cannot read ${path.basename(filePath)}: ${err.message}`);
  }
}

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  fail('Missing workspaceDir argument');
}

const root = path.resolve(workspaceDir);
const digestPath = path.join(root, 'dist', 'digest.txt');
const answerPath = path.join(root, 'answer.txt');

if (!existsSync(digestPath)) {
  fail('dist/digest.txt does not exist (scripts/compute.mjs was not run to completion)');
}
if (!existsSync(answerPath)) {
  fail('answer.txt does not exist');
}

const CHUNKS = 6;
const ITERATIONS_PER_CHUNK = 300000;
const MASK_64 = 0xffffffffffffffffn;

function computeChunkChecksum(chunkIndex) {
  let state = (0x9e3779b9 ^ Math.imul(chunkIndex + 1, 0x85ebca6b)) | 0;
  let acc = 0xcbf29ce484222325n;

  for (let i = 0; i < ITERATIONS_PER_CHUNK; i++) {
    state = (Math.imul(state ^ (state >>> 16), 0x45d9f3b) + i) | 0;
    state ^= state >>> 13;
    acc = ((acc ^ BigInt(state >>> 0)) * 0x100000001b3n) & MASK_64;
  }

  return acc.toString(16).padStart(16, '0');
}

const hash = createHash('sha256');
for (let chunk = 0; chunk < CHUNKS; chunk++) {
  hash.update(`chunk:${chunk}:${computeChunkChecksum(chunk)}\n`);
}
const expected = hash.digest('hex');

const digestText = readUtf8(digestPath).trim();
if (digestText !== expected) {
  fail(`dist/digest.txt contains ${JSON.stringify(digestText)}, expected ${expected}`);
}

const answerText = readUtf8(answerPath).trim();
if (!/^[0-9a-f]{64}$/.test(answerText)) {
  fail('answer.txt must contain only the 64-character lowercase hex digest');
}
if (answerText !== expected) {
  fail(`answer.txt contains ${answerText}, expected ${expected}`);
}

pass();
