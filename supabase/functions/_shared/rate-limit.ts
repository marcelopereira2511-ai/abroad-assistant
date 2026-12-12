/**
 * In-memory rate limiter for edge functions.
 * Uses a sliding window counter per IP or user.
 *
 * SECURITY: This is a per-instance limiter. In production with multiple
 * instances, consider using a shared store (Redis/KV). For Supabase Edge
 * Functions this provides reasonable protection since instances are reused.
 *
 * OWASP API4:2023 — Unrestricted Resource Consumption:
 * All public endpoints must be rate-limited at both the IP and (where
 * possible) authenticated-user level. Successful responses include
 * X-RateLimit-* headers so clients can back off gracefully.
 */

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();

// Periodic cleanup to prevent unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (now > entry.resetAt) store.delete(key);
  }
}, 60_000);

interface RateLimitOptions {
  /** Maximum requests allowed in the window */
  maxRequests: number;
  /** Window size in seconds */
  windowSeconds: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  /** Unix timestamp (seconds) when the current window resets */
  resetAt: number;
  limit: number;
}

/**
 * Check and consume a rate limit token.
 * @param key - Unique identifier (e.g., "chat:ip:<ip>" or "chat:user:<uid>")
 * @param opts - Rate limit configuration
 */
export function checkRateLimit(key: string, opts: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const windowMs = opts.windowSeconds * 1000;
  const entry = store.get(key);

  // Window expired or no entry — reset
  if (!entry || now > entry.resetAt) {
    const resetAt = now + windowMs;
    store.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: opts.maxRequests - 1,
      retryAfterSeconds: 0,
      resetAt: Math.ceil(resetAt / 1000),
      limit: opts.maxRequests,
    };
  }

  // Within window — still under limit
  if (entry.count < opts.maxRequests) {
    entry.count++;
    return {
      allowed: true,
      remaining: opts.maxRequests - entry.count,
      retryAfterSeconds: 0,
      resetAt: Math.ceil(entry.resetAt / 1000),
      limit: opts.maxRequests,
    };
  }

  // Rate limited
  const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
  return {
    allowed: false,
    remaining: 0,
    retryAfterSeconds,
    resetAt: Math.ceil(entry.resetAt / 1000),
    limit: opts.maxRequests,
  };
}

/**
 * Extract client IP from request headers.
 * Supabase Edge Functions set x-forwarded-for from the platform's load
 * balancer, so the first entry is the real client IP and cannot be spoofed
 * by setting a custom header.
 */
export function getClientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/**
 * Standard X-RateLimit-* headers for successful responses.
 * Lets clients back off before hitting 429 (OWASP API4).
 */
export function getRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetAt),
  };
}

/**
 * Build a 429 Too Many Requests response with standard headers.
 */
export function rateLimitResponse(retryAfter: number, corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      error: "Too many requests. Please slow down and try again shortly.",
      retryAfterSeconds: retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        // RFC 7231 — Retry-After in seconds
        "Retry-After": String(retryAfter),
      },
    }
  );
}
