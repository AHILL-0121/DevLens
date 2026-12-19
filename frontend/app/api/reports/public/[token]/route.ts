import { NextRequest, NextResponse } from "next/server";
import { shareTokenSchema } from "@/lib/validation";
import { getPublicReportByToken, safeError } from "@/lib/reports";

// Public fetch by share token. Private reports are indistinguishable from missing ones.
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  try {
    if (!shareTokenSchema.safeParse(params.token).success) return safeError("Not found", 404);
    const report = await getPublicReportByToken(params.token);
    if (!report) return safeError("Not found", 404);
    return NextResponse.json(
      {
        githubUsername: report.githubUsername,
        atsScore: report.atsScore,
        atsGrade: report.atsGrade,
        reportData: report.reportData,
        rubricVersion: report.rubricVersion,
        createdAt: report.createdAt,
      },
      { headers: { "X-Robots-Tag": "noindex" } },
    );
  } catch (err) {
    return safeError("Failed to fetch report", 500, err);
  }
}
