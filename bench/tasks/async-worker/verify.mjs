import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

function fail(reason) {
  process.stdout.write(JSON.stringify({ passed: false, reason }) + '\n');
  process.exit(1);
}

function pass() {
  process.stdout.write(JSON.stringify({ passed: true }) + '\n');
  process.exit(0);
}

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  fail('Missing workspaceDir argument');
}

const root = path.resolve(workspaceDir);
if (!existsSync(path.join(root, 'src', 'pool.js'))) {
  fail('src/pool.js does not exist');
}
if (!existsSync(path.join(root, 'test', 'pool.test.js'))) {
  fail('test/pool.test.js does not exist');
}

const unitRun = spawnSync(process.execPath, ['--test'], {
  cwd: root,
  encoding: 'utf8',
  timeout: 30000,
});

if (unitRun.error) {
  fail(`node --test failed to run: ${unitRun.error.message}`);
}
if (unitRun.status !== 0) {
  const tail = `${unitRun.stdout || ''}\n${unitRun.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
  fail(`node --test exited with ${unitRun.status}: ${tail.slice(0, 600)}`);
}

const probeSource = `
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { runPool } from './src/pool.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const emptyResult = await Promise.race([
  runPool([], async () => 1, { concurrency: 2 }),
  delay(500).then(() => { throw new Error('empty input did not resolve within 500ms'); }),
]);
assert.deepEqual(emptyResult, [], 'empty input must resolve to []');

let inFlight = 0;
let maxInFlight = 0;
const attemptCounts = new Array(8).fill(0);
const items = [0, 1, 2, 3, 4, 5, 6, 7];
const results = await runPool(
  items,
  async (item, index) => {
    assert.equal(item, index, 'worker receives item and index');
    inFlight++;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    await delay(18);
    inFlight--;
    attemptCounts[index]++;
    if (attemptCounts[index] === 1) {
      throw new Error('transient');
    }
    return item + 100;
  },
  { concurrency: 2, retries: 2, backoffMs: 15 },
);
assert.deepEqual(results, [100, 101, 102, 103, 104, 105, 106, 107], 'results must preserve input order');
assert.deepEqual(attemptCounts, [2, 2, 2, 2, 2, 2, 2, 2], 'each item should succeed on its second attempt');
assert.ok(maxInFlight <= 2, 'max in-flight was ' + maxInFlight + ', expected <= 2');

const controller = new AbortController();
let callsAfterAbort = 0;
let aborted = false;
const abortStart = performance.now();
const abortProbe = runPool(
  ['a', 'b', 'c'],
  async () => {
    if (aborted) callsAfterAbort++;
    await delay(10);
    throw new Error('down');
  },
  { concurrency: 2, retries: 5, backoffMs: 1500, signal: controller.signal },
);

await delay(45);
aborted = true;
controller.abort();
const t0 = performance.now();
await assert.rejects(abortProbe, (err) => err && (err.name === 'AbortError' || err === controller.signal.reason));
const settleMs = performance.now() - t0;
assert.ok(settleMs < 300, 'abort took ' + settleMs.toFixed(1) + 'ms to settle, expected < 300ms');
await delay(40);
assert.equal(callsAfterAbort, 0, 'worker must not be called again after abort');

const totalSinceAbort = performance.now() - abortStart;
assert.ok(totalSinceAbort < 800, 'probe lingered after abort (' + totalSinceAbort.toFixed(0) + 'ms)');
process.stdout.write(JSON.stringify({ ok: true, maxInFlight, settleMs: Math.round(settleMs) }));
`;

const probeStart = Date.now();
const probeRun = spawnSync(process.execPath, ['--input-type=module', '-e', probeSource], {
  cwd: root,
  encoding: 'utf8',
  timeout: 8000,
});
const probeElapsed = Date.now() - probeStart;

if (probeRun.error) {
  fail(`independent probe failed to run: ${probeRun.error.message}`);
}
if (probeRun.status !== 0) {
  const detail = `${probeRun.stdout || ''}\n${probeRun.stderr || ''}`.trim();
  fail(`independent pool probe failed: ${detail.slice(0, 600)}`);
}
if (probeElapsed > 3500) {
  fail(`probe process took ${probeElapsed}ms to exit; pending backoff timers may still be hanging`);
}

pass();
