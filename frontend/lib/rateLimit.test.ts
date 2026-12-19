import { describe, it, expect, vi } from "vitest";
import {
  MemoryRateLimitStore,
  PostgresRateLimitStore,
  cleanupRateLimitBuckets,
  rateLimit,
  setRateLimitStore,
  getClientIp,
} from "./rateLimit";

describe("rateLimit", () => {
  it("allows up to limit then blocks, and recovers after the window", async () => {
    setRateLimitStore(new MemoryRateLimitStore());
    const opt = { limit: 3, windowMs: 1000 };
    const t0 = 10_000;
    const r1 = await rateLimit("k", opt, t0);
    expect(r1).toEqual({ ok: true, remaining: 2, retryAfterSec: 0 });
    await rateLimit("k", opt, t0 + 10);
    const r3 = await rateLimit("k", opt, t0 + 20);
    expect(r3.ok).toBe(true);
    expect(r3.remaining).toBe(0);
    const r4 = await rateLimit("k", opt, t0 + 30);
    expect(r4.ok).toBe(false);
    expect(r4.retryAfterSec).toBe(1);
    const r5 = await rateLimit("k", opt, t0 + 5000);
    expect(r5.ok).toBe(true);
  });

  it("isolates keys", async () => {
    setRateLimitStore(new MemoryRateLimitStore());
    const opt = { limit: 1, windowMs: 1000 };
    expect((await rateLimit("a", opt, 1)).ok).toBe(true);
    expect((await rateLimit("b", opt, 1)).ok).toBe(true);
    expect((await rateLimit("a", opt, 2)).ok).toBe(false);
  });

  it("getClientIp prefers first x-forwarded-for", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } });
    expect(getClientIp(req)).toBe("1.2.3.4");
    expect(getClientIp(new Request("http://x"))).toBe("unknown");
  });
});

describe("PostgresRateLimitStore", () => {
  function fakeDb() {
    const rows = new Map<string, number>();
    const seen: { key: string; windowStart: Date }[] = [];
    const db = {
      rows,
      seen,
      deleted: [] as Date[],
      async $queryRaw(_q: TemplateStringsArray, key: string, windowStart: Date) {
        const k = `${key}|${windowStart.getTime()}`;
        rows.set(k, (rows.get(k) ?? 0) + 1);
        seen.push({ key, windowStart });
        return [{ count: rows.get(k) }];
      },
      rateLimitBucket: {
        async deleteMany(args: { where: { windowStart: { lt: Date } } }) {
          db.deleted.push(args.where.windowStart.lt);
          return { count: 3 };
        },
      },
    };
    return db;
  }

  it("counts per fixed window, blocks over the limit, and recovers next window", async () => {
    const db = fakeDb();
    setRateLimitStore(new PostgresRateLimitStore(db, "secret"));
    const opt = { limit: 2, windowMs: 1000 };
    expect((await rateLimit("ip:1.2.3.4", opt, 5000)).ok).toBe(true);
    expect((await rateLimit("ip:1.2.3.4", opt, 5100)).remaining).toBe(0);
    const denied = await rateLimit("ip:1.2.3.4", opt, 5200);
    expect(denied.ok).toBe(false);
    expect(denied.retryAfterSec).toBe(1);
    expect((await rateLimit("ip:1.2.3.4", opt, 6100)).ok).toBe(true);
  });

  it("never persists the raw key", async () => {
    const db = fakeDb();
    setRateLimitStore(new PostgresRateLimitStore(db, "secret"));
    await rateLimit("analyze:203.0.113.9", { limit: 5, windowMs: 1000 }, 1);
    expect(db.seen[0].key).toMatch(/^[0-9a-f]{64}$/);
    expect(db.seen[0].key).not.toContain("203.0.113.9");
  });

  it("fails open and logs a warning when the DB errors", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setRateLimitStore({ consume: () => Promise.reject(new Error("db down")) });
    const r = await rateLimit("k", { limit: 1, windowMs: 1000 }, 1);
    expect(r.ok).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("cleanupRateLimitBuckets deletes rows older than 24h", async () => {
    const db = fakeDb();
    const now = 10 * 24 * 3600 * 1000;
    expect(await cleanupRateLimitBuckets(db, now)).toBe(3);
    expect(db.deleted[0].getTime()).toBe(now - 24 * 3600 * 1000);
  });
});
