// Request pacing for the public X Layer endpoints (7 requests per second each, from their rate-limit headers) and for
// the OnchainOS API (310 per minute). A token bucket per endpoint plus retry with exponential backoff on 429/5xx and
// network errors.

const buckets = new Map<string, { next: number }>();

/** Waits until `key` may send one more request at `perSecond`. */
export async function pace(key: string, perSecond: number) {
  const gap = 1000 / perSecond;
  const b = buckets.get(key) ?? { next: 0 };
  buckets.set(key, b);
  const now = Date.now();
  const at = Math.max(now, b.next);
  b.next = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export const XLAYER_RPS = 6; // one below the published 7, for headroom
export const OKX_RPS = 4; // 240 per minute, below 310

/** Runs `fn` up to `tries` times, backing off 0.5 s, 1 s, 2 s... when it throws a retryable error. */
export async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String((e as Error)?.message ?? e);
      const retryable = /429|rate|limit|timeout|timed out|ECONN|fetch failed|50[0-9]|network/i.test(msg);
      if (!retryable || i === tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}
