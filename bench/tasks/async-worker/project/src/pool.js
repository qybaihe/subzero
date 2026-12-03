function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getAbortReason(signal) {
  if (signal && signal.reason !== undefined) {
    return signal.reason;
  }
  const err = new Error('The operation was aborted');
  err.name = 'AbortError';
  return err;
}

export async function runPool(items, worker, options = {}) {
  const {
    concurrency = 4,
    retries = 0,
    backoffMs = 100,
    signal,
  } = options;

  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  if (!Number.isInteger(retries) || retries < 0) {
    throw new RangeError('retries must be a non-negative integer');
  }

  const results = new Array(items.length);
  let nextIndex = 0;
  let active = 0;
  let finished = false;

  return new Promise((resolve, reject) => {
    const fail = (err) => {
      if (finished) return;
      finished = true;
      reject(err);
    };

    const onItemDone = () => {
      active--;
      if (finished) return;
      if (nextIndex >= items.length && active === 0) {
        finished = true;
        resolve(results);
        return;
      }
      launch();
    };

    const runItem = async (index) => {
      try {
        for (let attempt = 0; attempt <= retries; attempt++) {
          if (signal?.aborted) {
            throw getAbortReason(signal);
          }

          if (attempt > 0) {
            // Let queued items use the slot while this item backs off
            active--;
            launch();
            await sleep(backoffMs * attempt);
            active++;
          }

          try {
            results[index] = await worker(items[index], index);
            onItemDone();
            return;
          } catch (err) {
            if (attempt === retries) {
              throw err;
            }
          }
        }
      } catch (err) {
        fail(err);
      }
    };

    const launch = () => {
      if (finished) return;
      if (signal?.aborted) {
        fail(getAbortReason(signal));
        return;
      }
      while (active < concurrency && nextIndex < items.length) {
        const index = nextIndex++;
        active++;
        void runItem(index);
      }
    };

    launch();
  });
}
