import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import skillsData from "@/data/skills.json";
import { prisma as defaultPrisma } from "@/lib/prisma";
import type { Requirement } from "@/types/profile";

export const MAX_ROLES_PER_USER = 10;
export const MAX_REQUIREMENTS = 50;

const SKILL_IDS: ReadonlySet<string> = new Set(
  (skillsData as { skills: { id: string }[] }).skills.map((s) => s.id),
);

export function isKnownSkillId(id: string): boolean {
  return SKILL_IDS.has(id);
}

const requirementSchema = z
  .object({
    skill: z.string().refine(isKnownSkillId, "Unknown skill id"),
    level: z.enum(["must", "nice"]),
    years: z.number().int().min(0).max(30).optional(),
    raw: z.string().max(200).optional(),
  })
  .strict();

export const createRoleBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    requirements: z.array(requirementSchema).min(1).max(MAX_REQUIREMENTS),
  })
  .strict();
export type CreateRoleBody = z.infer<typeof createRoleBody>;

export const deleteRoleBody = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).strict();

type Db = Pick<PrismaClient, "customRole">;

export interface CustomRoleDto {
  id: string;
  name: string;
  requirements: Requirement[];
  createdAt: Date;
}

export async function listRoles(userId: string, db: Db = defaultPrisma): Promise<CustomRoleDto[]> {
  const rows = await db.customRole.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: MAX_ROLES_PER_USER,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    requirements: r.requirements as unknown as Requirement[],
    createdAt: r.createdAt,
  }));
}

export type CreateRoleResult =
  { ok: true; role: CustomRoleDto } | { ok: false; reason: "limit" | "duplicate" };

export async function createRole(
  userId: string,
  body: CreateRoleBody,
  db: Db = defaultPrisma,
): Promise<CreateRoleResult> {
  const count = await db.customRole.count({ where: { userId } });
  if (count >= MAX_ROLES_PER_USER) return { ok: false, reason: "limit" };
  const dup = await db.customRole.findFirst({ where: { userId, name: body.name }, select: { id: true } });
  if (dup) return { ok: false, reason: "duplicate" };
  const row = await db.customRole.create({
    data: { userId, name: body.name, requirements: body.requirements },
  });
  return {
    ok: true,
    role: {
      id: row.id,
      name: row.name,
      requirements: body.requirements as Requirement[],
      createdAt: row.createdAt,
    },
  };
}

/** Owner-only delete. Returns false when the role is not found for this user. */
export async function deleteRole(userId: string, id: string, db: Db = defaultPrisma): Promise<boolean> {
  const res = await db.customRole.deleteMany({ where: { id, userId } });
  return res.count > 0;
}
