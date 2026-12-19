import { describe, it, expect } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { recordSnapshot, getTrend, cleanupSnapshots, SNAPSHOT_DEDUPE_MS } from "./history";

type Row = {
  id: string;
  username: string;
  userId: string | null;
  rubricVersion: string;
  total: number;
  components: unknown;
  skillsTop: unknown;
  createdAt: Date;
};

function fakeDb() {
  const rows: Row[] = [];
  const db = {
    rows,
    profileSnapshot: {
      async findFirst({ where }: { where: { username: string; createdAt: { gte: Date } } }) {
        return rows.find((r) => r.username === where.username && r.createdAt >= where.createdAt.gte) ?? null;
      },
      async create({ data }: { data: Omit<Row, "id"> }) {
        rows.push({ ...data, id: String(rows.length + 1) });
      },
      async findMany({ where, take }: { where: { username: string }; take: number }) {
        return rows
          .filter((r) => r.username === where.username)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take);
      },
      async deleteMany({ where }: { where: { createdAt: { lt: Date } } }) {
        const before = rows.length;
        for (let i = rows.length - 1; i >= 0; i--)
          if (rows[i].createdAt < where.createdAt.lt) rows.splice(i, 1);
        return { count: before - rows.length };
      },
    },
  };
  return db as typeof db & Pick<PrismaClient, "profileSnapshot">;
}

const base = { username: "OctoCat", rubricVersion: "v1", total: 40, components: [], skillsTop: [] };
const H = 3600_000;

describe("history", () => {
  it("dedupes snapshots within 6 hours and lower-cases the username", async () => {
    const db = fakeDb();
    const t = 1_000_000_000_000;
    expect((await recordSnapshot(base, db, t)).recorded).toBe(true);
    expect((await recordSnapshot({ ...base, total: 50 }, db, t + SNAPSHOT_DEDUPE_MS - 1)).recorded).toBe(
      false,
    );
    expect((await recordSnapshot({ ...base, total: 50 }, db, t + SNAPSHOT_DEDUPE_MS + 1)).recorded).toBe(
      true,
    );
    expect(db.rows.map((r) => r.username)).toEqual(["octocat", "octocat"]);
  });

  it("returns points oldest first with delta vs previous", async () => {
    const db = fakeDb();
    const t = 1_000_000_000_000;
    await recordSnapshot({ ...base, total: 40 }, db, t);
    await recordSnapshot({ ...base, total: 47 }, db, t + 24 * H);
    const trend = await getTrend("OCTOCAT", 30, db);
    expect(trend.points.map((p) => p.total)).toEqual([40, 47]);
    expect(trend.latest?.total).toBe(47);
    expect(trend.delta).toBe(7);
  });

  it("has null delta with one point or when the rubric changed", async () => {
    const db = fakeDb();
    const t = 1_000_000_000_000;
    await recordSnapshot(base, db, t);
    expect((await getTrend("octocat", 30, db)).delta).toBeNull();
    await recordSnapshot({ ...base, rubricVersion: "v2", total: 60 }, db, t + 24 * H);
    const trend = await getTrend("octocat", 30, db);
    expect(trend.delta).toBeNull();
    expect(trend.comparable).toBe(false);
  });

  it("cleanup removes snapshots older than 12 months", async () => {
    const db = fakeDb();
    const now = 2_000_000_000_000;
    await recordSnapshot(base, db, now - 400 * 24 * H);
    await recordSnapshot({ ...base, total: 41 }, db, now - 10 * 24 * H);
    expect(await cleanupSnapshots(db, now)).toBe(1);
    expect(db.rows).toHaveLength(1);
  });
});
