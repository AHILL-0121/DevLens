/**
 * POST /api/analyze   body: { username }   -> 200 JSON. Fields are ADDITIVE; existing ones never change.
 *
 * New in this revision (all optional for older consumers):
 *   seniority:  { range: string, reasons: string[], confidence: "low" | "medium" }
 *               range like "Junior–Mid" (en dash) or "Insufficient evidence"; a hedged estimate, not a verdict.
 *               Also available to insights as a fact of kind "strength" in `facts`.
 *   repoDoctor: { name, url, expectedPointsAll: number,
 *                 missing: { id, label, action, points: number }[] }[]
 *               one entry per entry of `repos`; `missing` is ordered by points (score impact) descending.
 *               Items whose file listing was not fetched (README/tests/CI) are never reported as missing.
 *   nextMoves:  { text: string, points: number, kind: "repo" | "profile", repo?: string, url?: string }[]
 *               (was { text }[]). points = real profile-strength delta from recomputing the rubric.
 *   reachable:  number  profile strength (0-100) reached if all listed nextMoves are done, capped at 100.
 *   insights.about already carries the generated About blurb (string).
 *
 * Added after that (all additive):
 *   insights.bullets[].source: "llm" | "template"
 *               "template" bullets are deterministic statements of facts (verified by the same checker).
 *   insights.toppedUp: number
 *               how many template bullets were added because fewer than 3 LLM bullets survived verification
 *               (0 when none; mode stays "llm" as long as at least one verified LLM bullet remains).
 *   contributions: ContributionStats | null, with new optional fields (present only with a GITHUB_TOKEN):
 *               days: { date: "YYYY-MM-DD", count: number }[]   per-day counts, ascending, for the heatmap
 *               longestStreak: number                           longest run of consecutive active days
 *               (`analysis.contributions` omits `days` to avoid sending it twice.)
 *   profileReadme: { repoName: string, exists: boolean | null, suggestions: string[] }
 *               repoName is the login; exists = a repo with that name is in the fetched list (case-insensitive),
 *               null when the list was truncated or the login is unusable; suggestions are ordered steps.
 *   pinnedSuggestions: { name: string, url: string, reason: string }[]   up to 6; reason cites real numbers.
 * Other existing fields: generatedAt, user, analysis, roles, stats, profileStrength, languages,
 *   languagesBasis, repos, skills, contributions, insights, facts, notes, truncated.
 * Errors: 400 invalid username, 404 unknown user, 429 rate limited, 502 GitHub down, 500 other.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GitHubError } from "@/lib/github";
import { runAnalysis, toLlmFacts } from "@/lib/analysisService";
import { generateInsights } from "@/lib/insights";
import { computeNextMoves, repoDoctor } from "@/lib/repoDoctor";
import { repoQualityScore } from "@/lib/profileStrength";
import { suggestPinnedRepos, suggestProfileReadme } from "@/lib/profileReadme";
import { rankRoles } from "@/lib/roleMatcher";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { usernameSchema } from "@/lib/validation";
import { recordSnapshotFromAnalysis } from "@/lib/history";
import type { GitHubRepo } from "@/types/profile";

// lib/insights.ts reads prompts from disk.
export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({ username: usernameSchema });

function hygieneFor(repo: GitHubRepo): { label: string; ok: boolean }[] {
  const out: { label: string; ok: boolean }[] = [
    { label: "description", ok: Boolean(repo.description && repo.description.trim().length >= 15) },
    { label: "license", ok: Boolean(repo.license && (repo.license.spdx_id || repo.license.key)) },
    { label: "topics", ok: (repo.topics?.length ?? 0) > 0 },
  ];
  // README / tests / CI are only reported when the file listing was actually fetched.
  if (Array.isArray(repo.root_files)) {
    const files = repo.root_files;
    out.push({ label: "README", ok: files.some((f) => /^readme(\.|$)/i.test(f)) });
    out.push({
      label: "tests",
      ok: files.some((f) => /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\./i.test(f)),
    });
    out.push({
      label: "CI",
      ok: files.some((f) =>
        /^\.github\/workflows\/|^\.travis\.yml$|^\.circleci\/|^\.gitlab-ci\.yml$/i.test(f),
      ),
    });
  }
  return out;
}

function fixFirst(h: { label: string; ok: boolean }[]): string | undefined {
  const order = ["README", "license", "description", "tests", "CI", "topics"];
  const miss = order.find((l) => h.some((x) => x.label === l && !x.ok));
  return miss
    ? (
        {
          README: "Add a README",
          license: "Add a license",
          description: "Write a one-line description",
          tests: "Add tests",
          CI: "Add a CI workflow",
          topics: "Add topics",
        } as Record<string, string>
      )[miss]
    : undefined;
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rl = await rateLimit(`analyze:${ip}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Too many requests. Try again shortly.", retryAfterSec: rl.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid GitHub username (letters, numbers and single hyphens)." },
        { status: 400 },
      );
    }
    const username = parsed.data.username;

    const { data, full, sheet, seniority, generatedAt } = await runAnalysis(username);
    const { analysis, skillModel, strength, analyzedRepos } = full;
    // History snapshot: awaited so serverless does not cut it off. No-op without DATABASE_URL; never throws; deduped within 6 h.
    await recordSnapshotFromAnalysis({ username, strength, skillModel });
    const roles = rankRoles(skillModel);
    const insights = await generateInsights({ username, facts: toLlmFacts(sheet) });

    const factById = new Map(sheet.facts.map((f) => [f.id, f] as const));
    const bullets = insights.resumeBullets.map((b) => ({
      text: b.text,
      source: b.source ?? (insights.mode === "template" ? "template" : "llm"),
      cites: b.cites.map((id) => {
        const f = factById.get(id);
        const s = f?.sources[0];
        return { label: s?.repo ?? (f ? `${f.kind} fact ${id}` : id), url: s?.url };
      }),
    }));

    const topRepos = analyzedRepos
      .slice()
      .sort((a, b) => b.stargazers_count - a.stargazers_count)
      .slice(0, 6)
      .map((r) => {
        const hygiene = hygieneFor(r);
        return {
          name: r.name,
          url: r.html_url,
          description: r.description,
          stars: r.stargazers_count,
          language: r.language,
          pushedAt: r.pushed_at ?? r.updated_at,
          quality: Math.round(repoQualityScore(r).score * 100),
          hygiene,
          fixFirst: fixFirst(hygiene),
        };
      });

    const strengthState = { user: data.user, repos: data.repos, contributions: data.contributions };
    const topRaw = analyzedRepos
      .slice()
      .sort((a, b) => b.stargazers_count - a.stargazers_count)
      .slice(0, 6);
    const doctor = repoDoctor(topRaw, strengthState);
    const moves = computeNextMoves(strengthState);

    const c = analysis.contributions;
    const stats = [
      {
        label: "Original repos",
        value: analysis.totalRepos,
        detail: analysis.forksCount ? `${analysis.forksCount} forks excluded` : undefined,
      },
      {
        label: "Stars received",
        value: analysis.totalStars,
        detail: topRepos[0] ? `top repo ${topRepos[0].stars}` : undefined,
      },
      ...(c
        ? [
            { label: "Commits, 12 mo", value: c.totalCommits, detail: `${c.activeDays} active days` },
            { label: "Pull requests, 12 mo", value: c.totalPullRequests },
            { label: "Reviews, 12 mo", value: c.totalReviews },
          ]
        : [{ label: "Followers", value: data.user.followers }]),
    ];

    const body = {
      generatedAt,
      user: data.user,
      analysis: c ? { ...analysis, contributions: { ...c, days: undefined } } : analysis,
      roles: Object.fromEntries(roles.map((r) => [r.role, r])),
      stats,
      profileStrength: { ...strength, max: 100 },
      languages: Object.entries(analysis.languageDistribution)
        .sort((a, b) => b[1] - a[1])
        .map(([name, pct]) => ({ name, pct })),
      languagesBasis: analysis.bytesBased ? "by bytes" : "share of repos",
      repos: topRepos,
      skills: skillModel.skills
        .filter((s) => s.kind !== "adjacent")
        .slice(0, 24)
        .map((s) => ({
          name: s.name,
          proficiency: s.proficiency,
          evidence: s.evidence
            .map((e) => (typeof e === "string" ? e : ((e as { repo?: string }).repo ?? "")))
            .filter(Boolean),
        })),
      contributions: c ?? null,
      insights: {
        bullets,
        linkedinHeadline: insights.linkedinHeadline.text,
        about: insights.about.text,
        roadmap: insights.roadmap.map((r) => r.text),
        mode: insights.mode,
        model: insights.model,
        promptVersion: insights.promptVersion,
        fallbackReason: insights.fallbackReason,
        droppedClaims: insights.droppedClaims,
        toppedUp: insights.toppedUp ?? 0,
      },
      profileReadme: suggestProfileReadme({
        login: data.user.login,
        repos: data.repos,
        skillModel,
        strength,
        truncated: data.truncated,
      }),
      pinnedSuggestions: suggestPinnedRepos(data.repos, { login: data.user.login }),
      seniority: { range: seniority.range, reasons: seniority.reasons, confidence: seniority.confidence },
      repoDoctor: doctor,
      nextMoves: moves.moves,
      reachable: moves.reachable,
      facts: sheet.facts.map((f) => ({ id: f.id, text: f.text })),
      notes: [
        ...(analysis.dataNotes ?? []),
        ...(strength.unavailable.length
          ? [`Not measured: ${strength.unavailable.join(", ")}. The score is a lower bound.`]
          : []),
      ],
      truncated: analysis.truncated ?? false,
    };

    return NextResponse.json(body, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GitHubError) {
      const status =
        { invalid_username: 400, not_found: 404, rate_limited: 429, upstream: 502 }[error.code] ?? 500;
      const message =
        error.code === "upstream" ? "GitHub is unavailable right now. Try again shortly." : error.message;
      return NextResponse.json({ error: message }, { status });
    }
    console.error("Analysis error:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "An error occurred while analyzing the profile." }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    message: "DevLens API is running",
    endpoints: { analyze: "POST /api/analyze", match: "POST /api/match" },
  });
}
