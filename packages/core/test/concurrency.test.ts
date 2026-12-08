import { describe, expect, it } from "vitest";
import { createSemaphore, mapWithConcurrencyLimit } from "../src/index.js";

describe("createSemaphore", () => {
  it("clamps limits to integer >= 1 and grants immediate acquisition up to limit", async () => {
    const sem = createSemaphore(0);
    expect(sem.active).toBe(0);
    expect(sem.pending).toBe(0);
    const release = await sem.acquire();
    expect(sem.active).toBe(1);
    const queued = sem.acquire();
    expect(sem.active).toBe(1);
    expect(sem.pending).toBe(1);
    release();
    release();
    expect(sem.active).toBe(1);
    const releaseSecond = await queued;
    expect(sem.active).toBe(1);
    expect(sem.pending).toBe(0);
    releaseSecond();
    expect(sem.active).toBe(0);

    const fractional = createSemaphore(2.9);
    const a = await fractional.acquire();
    const b = await fractional.acquire();
    const waiting = fractional.acquire();
    expect(fractional.active).toBe(2);
    expect(fractional.pending).toBe(1);
    a();
    const c = await waiting;
    expect(fractional.active).toBe(2);
    b();
    c();
    expect(fractional.active).toBe(0);
  });

  it("queues FIFO and rejects aborted waiters without leaking slots", async () => {
    const sem = createSemaphore(1);
    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    await expect(sem.acquire(alreadyAborted.signal)).rejects.toThrow("aborted");
    expect(sem.active).toBe(0);

    const releaseFirst = await sem.acquire();
    const controller = new AbortController();
    const second = sem.acquire(controller.signal);
    const third = sem.acquire();
    const order: number[] = [];
    const trackedThird = third.then((release) => {
      order.push(3);
      return release;
    });
    controller.abort();
    await expect(second).rejects.toThrow("aborted");
    expect(sem.pending).toBe(1);
    expect(sem.active).toBe(1);

    releaseFirst();
    const releaseThird = await trackedThird;
    expect(order).toEqual([3]);
    expect(sem.active).toBe(1);
    expect(sem.pending).toBe(0);
    releaseThird();
    expect(sem.active).toBe(0);
  });
});

describe("mapWithConcurrencyLimit", () => {
  it("preserves input order while capping in-flight executions", async () => {
    let active = 0;
    let peak = 0;
    const output = await mapWithConcurrencyLimit([30, 5, 20, 1, 10], 2, async (delayMs, index) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      active -= 1;
      return `item-${index}`;
    });

    expect(output).toEqual(["item-0", "item-1", "item-2", "item-3", "item-4"]);
    expect(peak).toBe(2);
  });

  it("handles empty inputs and non-positive concurrency", async () => {
    expect(await mapWithConcurrencyLimit([], 4, async () => 1)).toEqual([]);
    let peak = 0;
    let active = 0;
    const output = await mapWithConcurrencyLimit([1, 2, 3], 0, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return value * 2;
    });
    expect(output).toEqual([2, 4, 6]);
    expect(peak).toBe(1);
  });
});
