import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runPool } from '../src/pool.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('preserves result order across out-of-order completions', async () => {
  const items = ['a', 'b', 'c', 'd'];
  const delays = { a: 30, b: 5, c: 15, d: 1 };
  const out = await runPool(
    items,
    async (item) => {
      await delay(delays[item]);
      return item.toUpperCase();
    },
    { concurrency: 2 },
  );
  assert.deepEqual(out, ['A', 'B', 'C', 'D']);
});

test('retries a flaky item until it succeeds', async () => {
  let calls = 0;
  const out = await runPool(
    ['job'],
    async () => {
      calls++;
      if (calls < 3) throw new Error('transient');
      return 'ok';
    },
    { concurrency: 2, retries: 2, backoffMs: 5 },
  );
  assert.deepEqual(out, ['ok']);
  assert.equal(calls, 3);
});

test('never exceeds concurrency cap when tasks reject and retry', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const attempts = new Map();
  const items = [0, 1, 2, 3, 4, 5];

  const out = await runPool(
    items,
    async (item) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await delay(15);
      inFlight--;
      const count = (attempts.get(item) ?? 0) + 1;
      attempts.set(item, count);
      if (count === 1) throw new Error('flaky');
      return item * 10;
    },
    { concurrency: 2, retries: 1, backoffMs: 20 },
  );

  assert.deepEqual(out, [0, 10, 20, 30, 40, 50]);
  assert.ok(maxInFlight <= 2, `max in-flight was ${maxInFlight}, expected <= 2`);
});

test('abort during retry backoff settles promptly', async () => {
  const controller = new AbortController();
  const started = Date.now();

  const poolPromise = runPool(
    ['x', 'y'],
    async () => {
      await delay(5);
      throw new Error('always fails');
    },
    { concurrency: 2, retries: 3, backoffMs: 800, signal: controller.signal },
  );

  setTimeout(() => controller.abort(), 50);

  await assert.rejects(poolPromise, (err) => err.name === 'AbortError');
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 250, `abort took ${elapsed}ms, expected < 250ms`);
});

test('rejects with worker error after exhausting retries', async () => {
  let calls = 0;
  await assert.rejects(
    runPool(
      ['only'],
      async () => {
        calls++;
        throw new Error('permanent failure');
      },
      { concurrency: 1, retries: 1, backoffMs: 5 },
    ),
    /permanent failure/,
  );
  assert.equal(calls, 2);
});
