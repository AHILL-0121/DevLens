/**
 * GET /api/badge/:username  ->  image/svg+xml "DevLens | profile strength N"
 * Always returns an SVG with status 200 (a grey "unavailable" badge on any error) so README
 * embeds never show a broken image. Cached for 10 minutes at the edge.
 */
import { NextRequest } from "next/server";
import { runAnalysis } from "@/lib/analysisService";
import { renderBadge } from "@/lib/badge";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { usernameSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 30;

const svg = (body: string, ok: boolean) =>
  new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": ok
        ? "public, max-age=300, s-maxage=600, stale-while-revalidate=3600"
        : "public, max-age=60, s-maxage=60",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });

export async function GET(request: NextRequest, ctx: { params: { username: string } }) {
  try {
    const parsed = usernameSchema.safeParse(
      decodeURIComponent(ctx.params.username ?? "").replace(/\.svg$/i, ""),
    );
    if (!parsed.success) return svg(renderBadge(null), false);
    const rl = await rateLimit(`badge:${getClientIp(request)}`, { limit: 30, windowMs: 60_000 });
    if (!rl.ok) return svg(renderBadge(null), false);
    const { full } = await runAnalysis(parsed.data);
    return svg(renderBadge(full.strength.total), true);
  } catch {
    return svg(renderBadge(null), false);
  }
}
