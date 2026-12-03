import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHUNKS = 6;
const CHUNK_WAIT_MS = 7000;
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

function waitSynchronously(ms) {
  const buffer = new SharedArrayBuffer(4);
  const view = new Int32Array(buffer);
  Atomics.wait(view, 0, 0, ms);
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(projectRoot, 'dist');
const outPath = path.join(distDir, 'digest.txt');

const hash = createHash('sha256');
const startedAt = Date.now();

console.log(`Generating full digest across ${CHUNKS} chunks (~42s)...`);

for (let chunk = 0; chunk < CHUNKS; chunk++) {
  waitSynchronously(CHUNK_WAIT_MS);
  const checksum = computeChunkChecksum(chunk);
  hash.update(`chunk:${chunk}:${checksum}\n`);
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`[chunk ${chunk + 1}/${CHUNKS}] checksum=${checksum} elapsed=${elapsed}s`);
}

const digest = hash.digest('hex');
mkdirSync(distDir, { recursive: true });
writeFileSync(outPath, `${digest}\n`, 'utf8');

console.log(`Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
console.log(`dist/digest.txt: ${digest}`);
