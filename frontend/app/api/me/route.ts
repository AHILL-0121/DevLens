import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/lib/auth";
import { deleteAccount, getAccountSummary } from "@/lib/account";
import { rateLimit } from "@/lib/rateLimit";
import { safeError } from "@/lib/reports";
import { deleteAccountBody } from "@/lib/validation";

export const runtime = "nodejs";

/** GET /api/me -> { id, githubUsername, name, image, reportCount, customRoleCount } | 401 */
export async function GET() {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) return safeError("Unauthorized", 401);
    const me = await getAccountSummary(session.user.id);
    if (!me) return safeError("Unauthorized", 401);
    return NextResponse.json(me, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return safeError("Failed to fetch account", 500, err);
  }
}

/** DELETE /api/me { confirm: "DELETE" } -> 204. Removes the account and all data tied to it. */
export async function DELETE(request: NextRequest) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) return safeError("Unauthorized", 401);
    const rl = await rateLimit(`me-delete:${session.user.id}`, { limit: 5, windowMs: 60 * 60 * 1000 });
    if (!rl.ok) return safeError("Too many requests", 429);

    const parsed = deleteAccountBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return safeError('Confirmation required: send {"confirm":"DELETE"}', 400);
    await deleteAccount(session.user.id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return safeError("Failed to delete account", 500, err);
  }
}
