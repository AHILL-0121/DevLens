/**
 * Fixed/sliding-window rate limiter with swappable stores.
 *
 * - Default: MemoryRateLimitStore (per instance; best effort on serverless).
 * - `RATE_LIMIT_STORE=postgres` + `DATABASE_URL`: PostgresRateLimitStore (shared across
 *   instances). Keys are HMAC-hashed before they are written, so raw IPs are never stored.
 * - The limiter FAILS OPEN: if the store throws, the request is allowed and a warning is logged.
 */
import { hashKey, RATE_LIMIT_RETENTION_MS } from "@/lib/privacy";

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimitStore {
  /**
   * Record a hit and return the number of hits in the current window (including this one)
   * and the ms timestamp at which the window frees up.
   */
  consume(key: string, now: number, windowMs: number): Promise<{ count: number; resetAt: number }>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, number[]>();
  private lastSweep = 0;

  async consume(key: string, now: number, windowMs: number) {
    const fresh = (this.buckets.get(key) ?? []).filter((t) => now - t < windowMs);
    fresh.push(now);
    this.buckets.set(key, fresh);
    this.sweep(now, windowMs);
    // Sliding window: freed when the oldest in-window hit expires.
    return { count: fresh.length, resetAt: fresh[0] + windowMs };
  }

  private sweep(now: number, windowMs: number) {
    if (now - this.lastSweep < windowMs) return;
    this.lastSweep = now;
    this.buckets.forEach((ts, k) => {
      if (ts.length === 0 || now - ts[ts.length - 1] >= windowMs) this.buckets.delete(k);
    });
  }
}

/** The subset of PrismaClient this store needs (lets tests pass a fake). */
export interface RateLimitDb {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  rateLimitBucket: {
    deleteMany(args: { where: { windowStart: { lt: Date } } }): Promise<{ count: number }>;
  };
}

/** Fixed-window counter in Postgres; one atomic INSERT ... ON CONFLICT per hit. */
export class PostgresRateLimitStore implements RateLimitStore {
  private lastCleanup = 0;

  constructor(
    private db: RateLimitDb,
    private secret?: string,
  ) {}

  async consume(key: string, now: number, windowMs: number) {
    const windowStartMs = Math.floor(now / windowMs) * windowMs;
    const windowStart = new Date(windowStartMs);
    const hashed = hashKey(`${windowMs}:${key}`, this.secret);
    const rows = (await this.db.$queryRaw`
      INSERT INTO "RateLimitBucket" ("key", "windowStart", "count")
      VALUES (${hashed}, ${windowStart}, 1)
      ON CONFLICT ("key", "windowStart")
      DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
      RETURNING "count"`) as { count: number | bigint }[];
    const count = Number(rows[0]?.count ?? 1);
    this.maybeCleanup(now);
    return { count, resetAt: windowStartMs + windowMs };
  }

  private maybeCleanup(now: number) {
    if (now - this.lastCleanup < 60 * 60 * 1000) return;
    this.lastCleanup = now;
    void cleanupRateLimitBuckets(this.db, now).catch(() => undefined);
  }
}

/** Delete buckets older than the retention window (24 h). Returns rows deleted. */
export async function cleanupRateLimitBuckets(
  db: Pick<RateLimitDb, "rateLimitBucket">,
  now: number = Date.now(),
  retentionMs: number = RATE_LIMIT_RETENTION_MS,
): Promise<number> {
  const res = await db.rateLimitBucket.deleteMany({
    where: { windowStart: { lt: new Date(now - retentionMs) } },
  });
  return res.count;
}

let store: RateLimitStore | undefined;
let storePromise: Promise<RateLimitStore> | undefined;

export function setRateLimitStore(next: RateLimitStore | undefined) {
  store = next;
  storePromise = undefined;
}

async function resolveStore(): Promise<RateLimitStore> {
  if (store) return store;
  storePromise ??= (async () => {
    if (process.env.RATE_LIMIT_STORE === "postgres" && process.env.DATABASE_URL) {
      const { prisma } = await import("@/lib/prisma");
      return new PostgresRateLimitStore(prisma as unknown as RateLimitDb);
    }
    return new MemoryRateLimitStore();
  })();
  store = await storePromise;
  return store;
}

export async function rateLimit(
  key: string,
  { limit, windowMs }: RateLimitOptions,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  let hit: { count: number; resetAt: number };
  try {
    hit = await (await resolveStore()).consume(key, now, windowMs);
  } catch (err) {
    // Fail open: a broken limiter must never lock users out.
    console.warn(
      "rate limiter unavailable, allowing request",
      process.env.NODE_ENV === "production" ? "" : err,
    );
    return { ok: true, remaining: limit, retryAfterSec: 0 };
  }
  if (hit.count > limit) {
    return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((hit.resetAt - now) / 1000)) };
  }
  return { ok: true, remaining: limit - hit.count, retryAfterSec: 0 };
}

/** Best-effort client IP behind Vercel / proxies. Hash it (see lib/privacy.ts) before persisting. */
export function getClientIp(request: Request): string {
  const h = request.headers;
  const fwd = h.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0].trim();
    if (first) return first;
  }
  return h.get("x-real-ip")?.trim() || "unknown";
}
