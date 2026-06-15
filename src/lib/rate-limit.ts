/**
 * Simple in-memory rate limiter for auth endpoints.
 * Uses a sliding window counter per IP address.
 * In production, replace with Redis-backed rate limiting (e.g., Upstash).
 */

type WindowEntry = {
  count: number;
  windowStart: number;
};

const store = new Map<string, WindowEntry>();

// Clean up old entries every 10 minutes to prevent memory leaks
setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [key, entry] of store.entries()) {
    if (entry.windowStart < cutoff) store.delete(key);
  }
}, 10 * 60 * 1000);

const WINDOW_MS = 60 * 1000; // 1 minute window
const MAX_REQUESTS = 10;      // max 10 auth attempts per minute per IP

export function checkRateLimit(ip: string): { allowed: boolean; retryAfterMs: number } {
  const now = Date.now();
  const entry = store.get(ip);

  if (!entry || now - entry.windowStart > WINDOW_MS) {
    // New window
    store.set(ip, { count: 1, windowStart: now });
    return { allowed: true, retryAfterMs: 0 };
  }

  if (entry.count >= MAX_REQUESTS) {
    const retryAfterMs = WINDOW_MS - (now - entry.windowStart);
    return { allowed: false, retryAfterMs };
  }

  entry.count += 1;
  return { allowed: true, retryAfterMs: 0 };
}
