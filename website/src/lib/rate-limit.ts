type HeadersLike = { headers: { get: (key: string) => string | null } };

/**
 * Prefer proxy-populated headers. The hosting layer must overwrite client-supplied
 * forwarding headers before requests reach this application.
 */
export function getClientIp(req: HeadersLike): string {
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return vercelIp?.trim() || realIp?.trim() || forwarded || "unknown";
}

/**
 * Best-effort limiter for one running instance. Production must supply a shared
 * store (for example Redis/KV) when it runs more than one instance.
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const store = new Map<string, { count: number; windowStart: number }>();
  let nextCleanupAt = 0;

  return function isRateLimited(ip: string): boolean {
    const now = Date.now();
    if (now >= nextCleanupAt) {
      for (const [key, entry] of store) {
        if (now - entry.windowStart > windowMs) store.delete(key);
      }
      nextCleanupAt = now + Math.min(windowMs, 60_000);
    }

    const entry = store.get(ip);
    if (!entry || now - entry.windowStart > windowMs) {
      store.set(ip, { count: 1, windowStart: now });
      return false;
    }
    if (entry.count >= maxRequests) return true;
    entry.count += 1;
    return false;
  };
}