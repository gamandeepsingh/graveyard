import "server-only";
import { LRUCache } from "lru-cache";

/**
 * Spaces out request starts so we stay under a provider's per-minute limit,
 * while still allowing several requests in flight at once.
 */
export function createThrottle(maxPerMinute: number, maxConcurrent: number) {
  const minGapMs = Math.ceil(60_000 / maxPerMinute);
  let nextSlot = 0;
  let active = 0;
  const waiters: Array<() => void> = [];

  async function acquire() {
    if (active >= maxConcurrent) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active++;
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + minGapMs;
    if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  }

  function release() {
    active--;
    waiters.shift()?.();
  }

  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export function createCache<V extends {}>(max: number, ttlMs: number) {
  return new LRUCache<string, V>({ max, ttl: ttlMs });
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly provider: string,
  ) {
    super(message);
  }
}
