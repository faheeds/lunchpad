/**
 * Small in-memory sliding-window limiter, keyed by a caller-supplied string
 * (the route passes the client IP). Nothing is persisted or logged: keys
 * live only in this process's memory and are dropped when their window
 * passes. Like lib/mfa-server.ts it is per serverless instance, which is
 * enough to stop a single client hammering one instance.
 */
export type RateLimiter = {
  check(key: string): { ok: true } | { ok: false; retryAfterMs: number };
};

export function createRateLimiter(opts: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const { limit, windowMs } = opts;
  const now = opts.now ?? Date.now;
  const hits = new Map<string, number[]>();

  return {
    check(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { ok: false, retryAfterMs: windowMs - (t - recent[0]) };
      }
      recent.push(t);
      hits.set(key, recent);
      // Keep memory bounded: sweep expired keys once the map gets large.
      if (hits.size > 5000) {
        for (const [k, v] of hits) {
          if (v.length === 0 || t - v[v.length - 1] >= windowMs) hits.delete(k);
        }
      }
      return { ok: true };
    },
  };
}
