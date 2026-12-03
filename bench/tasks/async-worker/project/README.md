# async-pool

A small ESM promise pool for running async workers with bounded concurrency, linear backoff retries, and `AbortSignal` cancellation.

## API

```js
import { runPool } from './src/pool.js';

const results = await runPool(items, async (item, index) => {
  return fetchItem(item);
}, {
  concurrency: 4,
  retries: 2,
  backoffMs: 100,
  signal: abortController.signal,
});
```

### Contract

- At most `concurrency` calls to `worker(item, index)` may be in flight at any moment, including while failed attempts are backing off for a retry.
- Each item is attempted up to `retries + 1` times, waiting `backoffMs * attempt` ms before retry `attempt` (1-based).
- Results are returned as an array in the same order as `items`. An empty `items` array resolves to `[]`.
- If an item still fails after all retries, the pool rejects with that error and stops starting new items.
- If `signal` is already aborted or aborts while running or during backoff, the returned promise rejects promptly with `signal.reason` (or an `Error` named `AbortError`), pending backoff timers are cancelled so they do not keep the process alive, and no further attempts are started.
- Invalid `concurrency` (< 1) or `retries` (< 0) throws `RangeError`.
