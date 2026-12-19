import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { reportIdSchema, updateReportBody } from "@/lib/validation";
import { generateShareToken, safeError } from "@/lib/reports";

type Ctx = { params: { id: string } };

async function loadOwned(id: string) {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id) return { error: safeError("Unauthorized", 401) } as const;
  if (!reportIdSchema.safeParse(id).success) return { error: safeError("Not found", 404) } as const;
  const report = await prisma.report.findFirst({ where: { id, userId: session.user.id } });
  if (!report) return { error: safeError("Not found", 404) } as const;
  return { report } as const;
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const r = await loadOwned(params.id);
    if ("error" in r) return r.error;
    return NextResponse.json(r.report);
  } catch (err) {
    return safeError("Failed to fetch report", 500, err);
  }
}

// Toggle visibility. Making a report public mints a token if none exists.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const r = await loadOwned(params.id);
    if ("error" in r) return r.error;
    const parsed = updateReportBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return safeError("Invalid request", 400);
    const { isPublic } = parsed.data;
    const updated = await prisma.report.update({
      where: { id: r.report.id },
      data: {
        isPublic,
        shareToken: isPublic ? (r.report.shareToken ?? generateShareToken()) : r.report.shareToken,
      },
      select: { id: true, isPublic: true, shareToken: true },
    });
    return NextResponse.json(updated);
  } catch (err) {
    return safeError("Failed to update report", 500, err);
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  try {
    const r = await loadOwned(params.id);
    if ("error" in r) return r.error;
    await prisma.report.delete({ where: { id: r.report.id } });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return safeError("Failed to delete report", 500, err);
  }
}
