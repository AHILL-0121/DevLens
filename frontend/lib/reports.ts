import crypto from "crypto";
import { NextResponse } from "next/server";
import type { Report } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runAnalysis, toLlmFacts } from "@/lib/analysisService";
import { generateInsights } from "@/lib/insights";
import { rankRoles } from "@/lib/roleMatcher";
import { recordSnapshotFromAnalysis } from "@/lib/history";

export function generateShareToken(): string {
  return crypto.randomBytes(16).toString("base64url");
}

/** Never leak internals: generic message to clients; detail only logged outside production. */
export function safeError(message: string, status: number, err?: unknown) {
  if (err !== undefined) {
    console.error(message, process.env.NODE_ENV === "production" ? "" : err);
  }
  return NextResponse.json({ error: message }, { status });
}

/** Only isPublic reports resolve by token. */
export async function getPublicReportByToken(token: string): Promise<Report | null> {
  return prisma.report.findFirst({ where: { shareToken: token, isPublic: true } });
}

export interface GeneratedReport {
  githubUsername: string;
  reportData: Record<string, unknown>;
  facts: unknown;
  scores: unknown;
  /** profile strength total (0..100); column name kept for API compatibility */
  atsScore: number;
  /** profile strength label, e.g. "Strong" */
  atsGrade: string;
  rubricVersion: string;
  promptVersion?: string;
  model?: string;
}

/**
 * Builds the saved-report snapshot entirely on the server from public GitHub data.
 * Also records a history snapshot (deduped, best effort).
 */
export async function generateReportServerSide(
  username: string,
  opts: { userId?: string | null } = {},
): Promise<GeneratedReport> {
  const { data, full, sheet, generatedAt } = await runAnalysis(username);
  const { analysis, skillModel, strength } = full;
  const roles = rankRoles(skillModel);
  const insights = await generateInsights({ username, facts: toLlmFacts(sheet) });

  const reportData: Record<string, unknown> = {
    generatedAt,
    user: data.user,
    analysis,
    roles: Object.fromEntries(roles.map((r) => [r.role, r])),
    profileStrength: { ...strength, max: 100 },
    languages: Object.entries(analysis.languageDistribution)
      .sort((a, b) => b[1] - a[1])
      .map(([name, pct]) => ({ name, pct })),
    skills: skillModel.skills
      .filter((s) => s.kind !== "adjacent")
      .slice(0, 24)
      .map((s) => ({ id: s.id, name: s.name, proficiency: s.proficiency, confidence: s.confidence })),
    insights: {
      bullets: insights.resumeBullets.map((b) => ({ text: b.text, cites: b.cites })),
      linkedinHeadline: insights.linkedinHeadline.text,
      about: insights.about.text,
      roadmap: insights.roadmap.map((r) => r.text),
      mode: insights.mode,
      model: insights.model,
      promptVersion: insights.promptVersion,
      fallbackReason: insights.fallbackReason,
    },
    facts: sheet.facts.map((f) => ({ id: f.id, text: f.text })),
    notes: strength.unavailable.length
      ? [`Not measured: ${strength.unavailable.join(", ")}. The score is a lower bound.`]
      : [],
  };

  await recordSnapshotFromAnalysis({ username, strength, skillModel, userId: opts.userId });

  const llm = insights.mode === "llm";
  return {
    githubUsername: data.user.login,
    reportData,
    facts: sheet.facts,
    scores: {
      profileStrength: {
        total: strength.total,
        label: strength.label,
        components: strength.components.map((c) => ({ id: c.id, points: c.points, max: c.max })),
      },
    },
    atsScore: strength.total,
    atsGrade: strength.label,
    rubricVersion: strength.rubricVersion,
    promptVersion: insights.promptVersion,
    model: llm ? insights.model : undefined,
  };
}
