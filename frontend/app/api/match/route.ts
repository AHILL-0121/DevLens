import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GitHubError } from "@/lib/github";
import { runAnalysis } from "@/lib/analysisService";
import {
  extractRequirementsRuleBased,
  matchProfileToRequirements,
  normalizeRequirements,
} from "@/lib/jdMatch";
import { extractRequirementsLLM } from "@/lib/insights";
import { isLlmConfigured } from "@/lib/llm";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { usernameSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({
  username: usernameSchema,
  jobDescription: z.string().min(20, "Paste a longer job description.").max(8000),
});

export async function POST(request: NextRequest) {
  try {
    const rl = await rateLimit(`match:${getClientIp(request)}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Too many requests. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request." },
        { status: 400 },
      );
    }
    const { username, jobDescription } = parsed.data;

    const { full, data } = await runAnalysis(username);

    // The LLM only extracts requirements; the score is always computed by code.
    let method: "llm" | "rules" = "rules";
    let requirements = extractRequirementsRuleBased(jobDescription);
    if (isLlmConfigured()) {
      try {
        const extracted = await extractRequirementsLLM(jobDescription);
        const normalized = normalizeRequirements(extracted);
        if (normalized.length > 0) {
          requirements = normalized;
          method = "llm";
        }
      } catch {
        /* fall back to the rule-based extractor */
      }
    }
    if (requirements.length === 0) {
      return NextResponse.json(
        { error: "No recognizable skills found in that description." },
        { status: 422 },
      );
    }

    const result = matchProfileToRequirements(full.skillModel, requirements, full.analyzedRepos);
    const names = (list: typeof result.have) => list.map((r) => r.skillName);
    void data;
    return NextResponse.json(
      {
        method,
        score: result.score,
        have: names(result.have),
        adjacent: names(result.adjacent),
        gap: names(result.gap),
        detail: result,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof GitHubError) {
      const status =
        { invalid_username: 400, not_found: 404, rate_limited: 429, upstream: 502 }[error.code] ?? 500;
      return NextResponse.json(
        { error: error.code === "upstream" ? "GitHub is unavailable right now." : error.message },
        { status },
      );
    }
    console.error("Match error:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Could not match that description." }, { status: 500 });
  }
}
