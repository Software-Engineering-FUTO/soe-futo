/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fixed-window rate limiter (build plan Phase 1).
 *
 * This in-memory implementation is per-process/per-isolate: on Cloudflare
 * Workers each isolate counts separately, so it blunts bursts but is not a
 * distributed limit. Phase 2 should back the same interface with a shared
 * store (Durable Object / KV / Postgres) for login and vote endpoints.
 * Keys must not contain raw secrets; callers pass e.g. `login:<ip>`.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Requests left in the current window after this one. */
  remaining: number;
  /** Epoch ms when the current window resets. */
  resetAt: number;
  /** Ms to wait before retrying; 0 when allowed. */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

interface Window {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter implements RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #windows = new Map<string, Window>();

  constructor(options: { limit: number; windowMs: number; now?: () => number }) {
    if (!Number.isInteger(options.limit) || options.limit < 1) {
      throw new Error("rate limit must be a positive integer");
    }
    if (!(options.windowMs > 0)) {
      throw new Error("rate limit window must be positive");
    }
    this.#limit = options.limit;
    this.#windowMs = options.windowMs;
    this.#now = options.now ?? Date.now;
  }

  check(key: string): RateLimitResult {
    const now = this.#now();
    this.#prune(now);
    let window = this.#windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.#windowMs };
      this.#windows.set(key, window);
    }
    window.count += 1;
    const allowed = window.count <= this.#limit;
    return {
      allowed,
      remaining: Math.max(0, this.#limit - window.count),
      resetAt: window.resetAt,
      retryAfterMs: allowed ? 0 : Math.max(0, window.resetAt - now),
    };
  }

  /** Drop expired windows so attacker-chosen keys cannot grow memory forever. */
  #prune(now: number) {
    if (this.#windows.size < 1024) return;
    for (const [key, window] of this.#windows) {
      if (window.resetAt <= now) this.#windows.delete(key);
    }
  }
}
