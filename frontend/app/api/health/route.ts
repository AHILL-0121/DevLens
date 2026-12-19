/**
 * GET /api/health -> { status: "ok" | "degraded", time: ISO string,
 *   checks: { database: "ok" | "skipped" | "error", llm: "configured" | "not_configured",
 *             githubToken: "configured" | "not_configured", oauth: "configured" | "not_configured" } }
 * HTTP 200 whenever the process can serve (including "degraded"); 503 only if the handler itself fails.
 * Never includes secrets or error text. `Cache-Control: no-store`.
 */
import { NextResponse } from "next/server";
import { computeHealth } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const env = process.env;
    const report = await computeHealth({
      database: env.DATABASE_URL
        ? async () => {
            const { prisma } = await import("@/lib/prisma");
            return prisma.$queryRaw`SELECT 1`;
          }
        : undefined,
      llmConfigured: Boolean(env.GROQ_API_KEY),
      githubTokenConfigured: Boolean(env.GITHUB_TOKEN),
      oauthConfigured: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
      timeoutMs: 2000,
    });
    return NextResponse.json(report, { status: 200, headers });
  } catch {
    return NextResponse.json(
      { status: "degraded", time: new Date().toISOString() },
      { status: 503, headers },
    );
  }
}
