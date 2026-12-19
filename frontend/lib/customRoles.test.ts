import { describe, it, expect } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  createRole,
  createRoleBody,
  deleteRole,
  isKnownSkillId,
  listRoles,
  MAX_ROLES_PER_USER,
} from "./customRoles";

function fakeDb() {
  const rows: { id: string; userId: string; name: string; requirements: unknown; createdAt: Date }[] = [];
  const db = {
    rows,
    customRole: {
      async count({ where }: { where: { userId: string } }) {
        return rows.filter((r) => r.userId === where.userId).length;
      },
      async findFirst({ where }: { where: { userId: string; name: string } }) {
        return rows.find((r) => r.userId === where.userId && r.name === where.name) ?? null;
      },
      async findMany({ where }: { where: { userId: string } }) {
        return rows.filter((r) => r.userId === where.userId);
      },
      async create({ data }: { data: { userId: string; name: string; requirements: unknown } }) {
        const row = { ...data, id: `id${rows.length + 1}xxxxxxx`, createdAt: new Date() };
        rows.push(row);
        return row;
      },
      async deleteMany({ where }: { where: { id: string; userId: string } }) {
        const i = rows.findIndex((r) => r.id === where.id && r.userId === where.userId);
        if (i >= 0) rows.splice(i, 1);
        return { count: i >= 0 ? 1 : 0 };
      },
    },
  };
  return db as typeof db & Pick<PrismaClient, "customRole">;
}

const reqs = [{ skill: "javascript", level: "must" as const }];

describe("customRoles validation", () => {
  it("validates skill ids against the taxonomy", () => {
    expect(isKnownSkillId("javascript")).toBe(true);
    expect(isKnownSkillId("not-a-skill")).toBe(false);
    expect(
      createRoleBody.safeParse({ name: "x", requirements: [{ skill: "nope", level: "must" }] }).success,
    ).toBe(false);
    expect(createRoleBody.safeParse({ name: "x", requirements: reqs }).success).toBe(true);
  });
  it("enforces size limits", () => {
    const many = Array.from({ length: 51 }, () => reqs[0]);
    expect(createRoleBody.safeParse({ name: "x", requirements: many }).success).toBe(false);
    expect(createRoleBody.safeParse({ name: "x", requirements: [] }).success).toBe(false);
    expect(createRoleBody.safeParse({ name: "", requirements: reqs }).success).toBe(false);
  });
});

describe("customRoles store", () => {
  it("caps at 10 roles, rejects duplicates, and is owner-scoped", async () => {
    const db = fakeDb();
    for (let i = 0; i < MAX_ROLES_PER_USER; i++)
      expect((await createRole("u1", { name: `r${i}`, requirements: reqs }, db)).ok).toBe(true);
    expect(await createRole("u1", { name: "extra", requirements: reqs }, db)).toEqual({
      ok: false,
      reason: "limit",
    });
    expect(await createRole("u2", { name: "r0", requirements: reqs }, db)).toMatchObject({ ok: true });
    expect(await createRole("u2", { name: "r0", requirements: reqs }, db)).toEqual({
      ok: false,
      reason: "duplicate",
    });
    expect(await listRoles("u2", db)).toHaveLength(1);
  });
  it("only the owner can delete", async () => {
    const db = fakeDb();
    const res = await createRole("u1", { name: "a", requirements: reqs }, db);
    if (!res.ok) throw new Error("setup");
    expect(await deleteRole("u2", res.role.id, db)).toBe(false);
    expect(await deleteRole("u1", res.role.id, db)).toBe(true);
  });
});
