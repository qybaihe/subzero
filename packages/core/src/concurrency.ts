export interface Semaphore {
  acquire(signal?: AbortSignal): Promise<() => void>;
  readonly active: number;
  readonly pending: number;
}

interface Waiter {
  readonly resolve: (release: () => void) => void;
  readonly reject: (error: Error) => void;
  readonly signal?: AbortSignal;
  readonly onAbort: () => void;
}

export function createSemaphore(limit: number): Semaphore {
  const capacity = Math.max(1, Math.floor(limit));
  let active = 0;
  const queue: Waiter[] = [];

  const makeRelease = (): (() => void) => {
    let released = false;
    return (): void => {
      if (released) {
        return;
      }
      released = true;
      active -= 1;
      drain();
    };
  };

  const drain = (): void => {
    while (active < capacity && queue.length > 0) {
      const next = queue.shift();
      if (next === undefined) {
        return;
      }
      next.signal?.removeEventListener("abort", next.onAbort);
      if (next.signal?.aborted) {
        next.reject(new Error("aborted"));
        continue;
      }
      active += 1;
      next.resolve(makeRelease());
    }
  };

  return {
    get active(): number {
      return active;
    },
    get pending(): number {
      return queue.length;
    },
    acquire(signal?: AbortSignal): Promise<() => void> {
      if (signal?.aborted) {
        return Promise.reject(new Error("aborted"));
      }
      if (active < capacity && queue.length === 0) {
        active += 1;
        return Promise.resolve(makeRelease());
      }
      return new Promise<() => void>((resolve, reject) => {
        const waiter: Waiter = {
          resolve,
          reject,
          ...(signal === undefined ? {} : { signal }),
          onAbort: (): void => {
            const index = queue.indexOf(waiter);
            if (index >= 0) {
              queue.splice(index, 1);
              reject(new Error("aborted"));
            }
          },
        };
        queue.push(waiter);
        signal?.addEventListener("abort", waiter.onAbort, { once: true });
      });
    },
  };
}

export async function mapWithConcurrencyLimit<TIn, TOut>(
  items: readonly TIn[],
  concurrency: number,
  fn: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
  const entries = Array.from(items.entries());
  const results = new Array<TOut>(entries.length);
  const limit = Math.max(1, Math.min(concurrency, entries.length));
  let nextIndex = 0;

  const worker = async (): Promise<void> => {
    while (nextIndex < entries.length) {
      const entry = entries[nextIndex];
      nextIndex += 1;
      if (entry !== undefined) {
        results[entry[0]] = await fn(entry[1], entry[0]);
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
