/**
 * POST /api/compare   body: { a: string, b: string }   (GitHub usernames)
 * 200 -> CompareResult (see lib/compare.ts):
 *   { a, b: { login, name, avatar, seniority: { range, confidence } },
 *     stats: { label, a: number|null, b: number|null }[],
 *     strength: { a, b, components: { id, name, max, a, b }[] },
 *     languages: { a, b: { name, pct }[] },
 *     skills: { shared: { id, name, category, a, b: SkillSide }[], onlyA, onlyB: UniqueSkill[] },
 *     roles: { a, b: { roleId, role, score }[] },   // best first
 *     differences: string[] }                         // deterministic plain-language sentences
 * 400 invalid body / same user twice, 404 unknown user, 429 rate limited, 502 GitHub down.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GitHubError } from "@/lib/github";
import { runAnalysis } from "@/lib/analysisService";
import { compareProfiles } from "@/lib/compare";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { usernameSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z
  .object({ a: usernameSchema, b: usernameSchema })
  .refine((v) => v.a.toLowerCase() !== v.b.toLowerCase(), { message: "Pick two different usernames." });

export async function POST(request: NextRequest) {
  try {
    // a comparison costs two analyses, so it counts double against the shared budget
    const rl = await rateLimit(`compare:${getClientIp(request)}`, { limit: 5, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Too many requests. Try again shortly.", retryAfterSec: rl.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Enter two valid GitHub usernames." },
        { status: 400 },
      );
    }
    const [A, B] = await Promise.all([runAnalysis(parsed.data.a), runAnalysis(parsed.data.b)]);
    return NextResponse.json(compareProfiles(A, B), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof GitHubError) {
      const status =
        { invalid_username: 400, not_found: 404, rate_limited: 429, upstream: 502 }[error.code] ?? 500;
      return NextResponse.json(
        {
          error:
            error.code === "upstream" ? "GitHub is unavailable right now. Try again shortly." : error.message,
        },
        { status },
      );
    }
    console.error("Compare error:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "An error occurred while comparing the profiles." }, { status: 500 });
  }
}
