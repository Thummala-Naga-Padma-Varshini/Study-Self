import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  timestamps: number[];
}

export interface RateLimiterOptions {
  /** Maximum number of requests allowed per IP within windowMs. */
  maxRequests: number;
  /** Rolling window duration in milliseconds. */
  windowMs: number;
  /** User-facing error message when limit is exceeded. */
  message?: string;
}

/**
 * Lightweight in-memory sliding-window rate limiter (per client IP).
 * Zero external dependencies; ideal for protecting Gemini API quota on a
 * shared study shelf where many students access the same server.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const { maxRequests, windowMs, message } = options;
  const buckets = new Map<string, RateBucket>();

  // Periodically prune stale IP entries so memory stays bounded.
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, bucket] of buckets.entries()) {
      const fresh = bucket.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        bucket.timestamps = fresh;
      }
    }
  }, Math.max(windowMs, 60_000));
  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;

    const bucket = buckets.get(ip) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error:
          message ||
          `Too many AI requests. Please wait ${retryAfterSec}s before trying again.`,
        retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    next();
  };
}

/** Default limiter for student Gemini AI actions (search rerank, chat, summarize, analyze). */
export const aiRateLimiter = createRateLimiter({
  maxRequests: Number(process.env.AI_RATE_LIMIT_PER_MIN) || 25,
  windowMs: 60_000,
  message: 'AI study limit reached for this minute. Please pause briefly and try again.',
});
