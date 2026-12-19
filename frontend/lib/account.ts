import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "@/lib/prisma";

type Db = Pick<PrismaClient, "user" | "report" | "customRole">;

export interface AccountSummary {
  id: string;
  githubUsername: string | null;
  name: string | null;
  image: string | null;
  reportCount: number;
  customRoleCount: number;
}

export async function getAccountSummary(
  userId: string,
  db: Db = defaultPrisma,
): Promise<AccountSummary | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, githubUsername: true, name: true, image: true },
  });
  if (!user) return null;
  const [reportCount, customRoleCount] = await Promise.all([
    db.report.count({ where: { userId } }),
    db.customRole.count({ where: { userId } }),
  ]);
  return { ...user, reportCount, customRoleCount };
}

/** Deletes the user; Account, Session, Report, CustomRole and ProfileSnapshot rows cascade. */
export async function deleteAccount(
  userId: string,
  db: Pick<PrismaClient, "user"> = defaultPrisma,
): Promise<boolean> {
  const res = await db.user.deleteMany({ where: { id: userId } });
  return res.count > 0;
}
