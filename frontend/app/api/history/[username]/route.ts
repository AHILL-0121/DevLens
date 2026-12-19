import { NextRequest, NextResponse } from "next/server";
import { getTrend } from "@/lib/history";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { usernameSchema } from "@/lib/validation";
import { safeError } from "@/lib/reports";

export const runtime = "nodejs";

/**
 * GET /api/history/[username]?limit=30
 * Public data only (snapshots are derived from public GitHub data). Returns
 * { username, points: [{createdAt,total,rubricVersion,components}], latest, delta, comparable }.
 */
export async function GET(request: NextRequest, { params }: { params: { username: string } }) {
  try {
    const name = usernameSchema.safeParse(params.username);
    if (!name.success) return safeError("Invalid username", 400);

    const rl = await rateLimit(`history:${getClientIp(request)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }

    const raw = Number(request.nextUrl.searchParams.get("limit") ?? 30);
    const limit = Number.isFinite(raw) ? Math.max(1, Math.min(100, Math.floor(raw))) : 30;
    const trend = await getTrend(name.data, limit);
    return NextResponse.json(trend, { headers: { "Cache-Control": "public, max-age=60" } });
  } catch (err) {
    return safeError("Failed to fetch history", 500, err);
  }
}
