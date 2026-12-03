/**
 * In-memory sliding-window rate limiter. Single-process deploy assumed (ruling R21):
 * counts are per Node process and reset on restart.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  function sweep(now: number) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [k, ts] of hits) {
      if (ts.length === 0 || ts[ts.length - 1] <= now - windowMs) hits.delete(k);
    }
  }

  return {
    /** Records an attempt for `key`; false when the key already used its `limit` in the window. */
    hit(key: string, now: number = Date.now()): boolean {
      sweep(now);
      const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
    size: () => hits.size,
  };
}

/** Client IP behind Cloudflare / Traefik: cf-connecting-ip, else the first x-forwarded-for hop. */
export function clientIp(h: Headers): string {
  const cf = h.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const first = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "unknown";
}
