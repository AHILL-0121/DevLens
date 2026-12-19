import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "@/lib/prisma";
import { SNAPSHOT_RETENTION_DAYS } from "@/lib/privacy";
import type { ProfileStrength, SkillModel } from "@/types/profile";

export const SNAPSHOT_DEDUPE_MS = 6 * 60 * 60 * 1000;

type Db = Pick<PrismaClient, "profileSnapshot">;

export interface SnapshotInput {
  username: string;
  userId?: string | null;
  rubricVersion: string;
  total: number;
  components: unknown;
  skillsTop: unknown;
}

export interface TrendPoint {
  createdAt: string;
  total: number;
  rubricVersion: string;
  components: unknown;
}

export interface Trend {
  username: string;
  /** oldest first */
  points: TrendPoint[];
  latest: TrendPoint | null;
  /** latest.total - previous.total; null when there is no previous point or the rubric changed */
  delta: number | null;
  /** false when the previous point used a different rubric version (delta suppressed) */
  comparable: boolean;
}

/** Record a snapshot unless one for the same username exists within the last 6 hours. */
export async function recordSnapshot(
  input: SnapshotInput,
  db: Db = defaultPrisma,
  now: number = Date.now(),
): Promise<{ recorded: boolean }> {
  const username = input.username.toLowerCase();
  const recent = await db.profileSnapshot.findFirst({
    where: { username, createdAt: { gte: new Date(now - SNAPSHOT_DEDUPE_MS) } },
    select: { id: true },
  });
  if (recent) return { recorded: false };
  await db.profileSnapshot.create({
    data: {
      username,
      userId: input.userId ?? null,
      rubricVersion: input.rubricVersion,
      total: Math.round(input.total),
      components: input.components as Prisma.InputJsonValue,
      skillsTop: input.skillsTop as Prisma.InputJsonValue,
      createdAt: new Date(now),
    },
  });
  return { recorded: true };
}

let lastCleanup = 0;
/** Enforce the documented 12-month retention without a cron: at most once an hour per instance, best effort. */
async function maybeCleanup(): Promise<void> {
  const now = Date.now();
  if (now - lastCleanup < 60 * 60 * 1000) return;
  lastCleanup = now;
  try {
    await cleanupSnapshots(defaultPrisma, now);
  } catch {
    /* retention is best effort; never affect the request */
  }
}

/**
 * Convenience for analysis routes. Best effort: never throws, no-op without DATABASE_URL.
 * Usage: `await recordSnapshotFromAnalysis({ username, strength, skillModel, userId })`.
 */
export async function recordSnapshotFromAnalysis(args: {
  username: string;
  strength: ProfileStrength;
  skillModel: SkillModel;
  userId?: string | null;
}): Promise<{ recorded: boolean }> {
  if (!process.env.DATABASE_URL) return { recorded: false };
  try {
    void maybeCleanup();
    return await recordSnapshot({
      username: args.username,
      userId: args.userId,
      rubricVersion: args.strength.rubricVersion,
      total: args.strength.total,
      components: args.strength.components.map((c) => ({
        id: c.id,
        name: c.name,
        max: c.max,
        points: c.points,
      })),
      skillsTop: args.skillModel.skills
        .filter((s) => s.kind !== "adjacent")
        .slice(0, 15)
        .map((s) => ({ id: s.id, name: s.name, proficiency: s.proficiency })),
    });
  } catch (err) {
    console.warn("snapshot not recorded", process.env.NODE_ENV === "production" ? "" : err);
    return { recorded: false };
  }
}

export async function getTrend(username: string, limit = 30, db: Db = defaultPrisma): Promise<Trend> {
  const name = username.toLowerCase();
  const take = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await db.profileSnapshot.findMany({
    where: { username: name },
    orderBy: { createdAt: "desc" },
    take,
    select: { createdAt: true, total: true, rubricVersion: true, components: true },
  });
  const points: TrendPoint[] = rows
    .map((r) => ({
      createdAt: r.createdAt.toISOString(),
      total: r.total,
      rubricVersion: r.rubricVersion,
      components: r.components,
    }))
    .reverse();
  const latest = points.length ? points[points.length - 1] : null;
  const prev = points.length > 1 ? points[points.length - 2] : null;
  const comparable = !prev || !latest || prev.rubricVersion === latest.rubricVersion;
  return {
    username: name,
    points,
    latest,
    delta: prev && latest && comparable ? latest.total - prev.total : null,
    comparable,
  };
}

/** Retention: delete snapshots older than 12 months. Returns rows deleted. Call from a cron. */
export async function cleanupSnapshots(db: Db = defaultPrisma, now: number = Date.now()): Promise<number> {
  const res = await db.profileSnapshot.deleteMany({
    where: { createdAt: { lt: new Date(now - SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000) } },
  });
  return res.count;
}
