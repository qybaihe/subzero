Our promise pool in `src/pool.js` (`runPool`) is misbehaving under failures and cancellation. Read `README.md` for the intended contract, then run `npm test` (`node --test`) to see the current failures.

Known symptoms from production:
- When workers reject and enter retry backoff, more `worker` calls run concurrently than the `concurrency` limit allows.
- Calling `AbortController.abort()` while tasks are waiting in retry backoff does not reject promptly and leaves backoff timers hanging.
- Passing an empty `items` array never resolves (it should resolve to `[]`).

Please fix `src/pool.js` without adding dependencies or changing the exported signature. Make sure the existing unit tests pass and add coverage in `test/pool.test.js` for empty input and any other edge cases you fix.

When done, report back what caused each symptom, how you fixed it, and confirmation that `node --test` passes.
