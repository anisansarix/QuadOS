import { RateLimitError } from "@/server/http/errors";

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, nowMs: number): RateLimitDecision;
  readonly size: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

/**
 * Bounded, single-node fixed-window in-process rate limiter store.
 * Prunes expired buckets automatically and enforces a hard entry cap to prevent
 * unbounded memory growth under IP-flooding attacks.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly maxEntries: number;
  private opsSincePrune = 0;

  constructor(maxEntries = 10_000) {
    this.maxEntries = Math.max(100, maxEntries);
  }

  get size(): number {
    return this.buckets.size;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.buckets) {
      if (entry.resetAtMs <= nowMs) {
        this.buckets.delete(key);
      }
    }
  }

  private evictOldestIfFull(nowMs: number): void {
    if (this.buckets.size < this.maxEntries) {
      return;
    }
    this.pruneExpired(nowMs);
    while (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  consume(key: string, limit: number, windowMs: number, nowMs: number): RateLimitDecision {
    this.opsSincePrune += 1;
    if (this.opsSincePrune >= 256) {
      this.opsSincePrune = 0;
      this.pruneExpired(nowMs);
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      this.evictOldestIfFull(nowMs);
      const resetAtMs = nowMs + windowMs;
      this.buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAtMs,
        retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
      };
    }

    if (existing.count >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAtMs: existing.resetAtMs,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }
}

export class RateLimiter {
  private readonly store: RateLimitStore;
  private readonly clock: () => number;

  constructor(
    store: RateLimitStore = new InMemoryRateLimitStore(),
    clock: () => number = Date.now,
  ) {
    this.store = store;
    this.clock = clock;
  }

  get size(): number {
    return this.store.size;
  }

  check(key: string, limit: number, windowMs: number): RateLimitDecision {
    const decision = this.store.consume(key, limit, windowMs, this.clock());
    if (!decision.allowed) {
      throw new RateLimitError({
        limit: decision.limit,
        remaining: decision.remaining,
        resetAtMs: decision.resetAtMs,
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
    return decision;
  }
}

export const defaultRateLimiter = new RateLimiter();

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length <= 64) {
      return first;
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 64) {
    return realIp;
  }
  return "local";
}

export interface EnforceRateLimitOptions {
  bucket: string;
  limit: number;
  windowMs: number;
  keySuffix?: string;
  limiter?: RateLimiter;
}

export function enforceRateLimit(
  request: Request,
  options: EnforceRateLimitOptions,
): RateLimitDecision | null {
  if (process.env.RATE_LIMIT_ENABLED === "false") {
    return null;
  }
  const actorKey = options.keySuffix?.trim() || extractClientIp(request);
  const fullKey = `${options.bucket}:${actorKey}`;
  const limiter = options.limiter ?? defaultRateLimiter;
  return limiter.check(fullKey, options.limit, options.windowMs);
}
