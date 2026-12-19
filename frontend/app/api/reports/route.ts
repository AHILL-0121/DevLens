import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import type { Prisma } from "@prisma/client";
import { getAuthOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rateLimit";
import { createReportBody, MAX_BODY_BYTES } from "@/lib/validation";
import { generateReportServerSide, generateShareToken, safeError } from "@/lib/reports";
import { GitHubError } from "@/lib/github";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET() {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) return safeError("Unauthorized", 401);

    const reports = await prisma.report.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        githubUsername: true,
        atsScore: true,
        atsGrade: true,
        isPublic: true,
        shareToken: true,
        rubricVersion: true,
        note: true,
        createdAt: true,
      },
    });
    return NextResponse.json(reports);
  } catch (err) {
    return safeError("Failed to fetch reports", 500, err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) return safeError("Unauthorized", 401);

    const rl = await rateLimit(`reports:${session.user.id}`, { limit: 20, windowMs: 60 * 60 * 1000 });
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }

    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return safeError("Request too large", 413);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return safeError("Invalid JSON", 400);
    }
    // Strict: any client-supplied report data is rejected.
    const parsed = createReportBody.safeParse(json);
    if (!parsed.success) return safeError("Invalid request", 400);
    const body = parsed.data;

    let gen;
    try {
      gen = await generateReportServerSide(body.githubUsername, { userId: session.user.id });
    } catch (err) {
      if (err instanceof GitHubError) {
        const status =
          { invalid_username: 400, not_found: 404, rate_limited: 429, upstream: 502 }[err.code] ?? 500;
        return safeError(err.code === "upstream" ? "GitHub is unavailable right now" : err.message, status);
      }
      throw err;
    }

    const report = await prisma.report.create({
      data: {
        userId: session.user.id,
        githubUsername: gen.githubUsername,
        reportData: gen.reportData as Prisma.InputJsonValue,
        facts: gen.facts as Prisma.InputJsonValue,
        scores: gen.scores as Prisma.InputJsonValue,
        atsScore: gen.atsScore,
        atsGrade: gen.atsGrade,
        rubricVersion: gen.rubricVersion,
        promptVersion: gen.promptVersion,
        model: gen.model,
        note: body.note,
        isPublic: body.isPublic,
        shareToken: body.isPublic ? generateShareToken() : null,
      },
      select: { id: true, isPublic: true, shareToken: true, createdAt: true },
    });

    return NextResponse.json(report, { status: 201 });
  } catch (err) {
    return safeError("Failed to save report", 500, err);
  }
}
