import type { Request, Response, NextFunction } from "express";

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

class MemoryRateLimiter {
  private store = new Map<string, RateLimitRecord>();

  constructor(
    private readonly windowMs: number,
    private readonly maxRequests: number,
    private readonly message: string
  ) {
    // Periodic cleanup of expired entries every minute
    setInterval(() => {
      const now = Date.now();
      for (const [key, record] of this.store.entries()) {
        if (record.resetAt <= now) {
          this.store.delete(key);
        }
      }
    }, 60000).unref();
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const ip =
        req.ip ||
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.socket.remoteAddress ||
        "unknown-ip";

      const key = `${req.path}:${ip}`;
      const now = Date.now();
      const record = this.store.get(key);

      if (!record || record.resetAt <= now) {
        this.store.set(key, { count: 1, resetAt: now + this.windowMs });
        res.setHeader("X-RateLimit-Limit", this.maxRequests);
        res.setHeader("X-RateLimit-Remaining", this.maxRequests - 1);
        next();
        return;
      }

      if (record.count >= this.maxRequests) {
        const retryAfter = Math.ceil((record.resetAt - now) / 1000);
        res.setHeader("Retry-After", retryAfter);
        res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: this.message,
            retryAfterSeconds: retryAfter
          }
        });
        return;
      }

      record.count += 1;
      res.setHeader("X-RateLimit-Limit", this.maxRequests);
      res.setHeader("X-RateLimit-Remaining", this.maxRequests - record.count);
      next();
    };
  }
}

// 15-minute window, max 20 login attempts per IP
export const authRateLimiter = new MemoryRateLimiter(
  15 * 60 * 1000,
  20,
  "Too many authentication attempts. Please try again later."
).middleware();

// 15-minute window, max 10 registration attempts per IP
export const registerRateLimiter = new MemoryRateLimiter(
  15 * 60 * 1000,
  10,
  "Too many registration requests from this network. Please try again later."
).middleware();
