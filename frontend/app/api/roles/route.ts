import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/lib/auth";
import {
  createRole,
  createRoleBody,
  deleteRole,
  deleteRoleBody,
  listRoles,
  MAX_ROLES_PER_USER,
} from "@/lib/customRoles";
import { rateLimit } from "@/lib/rateLimit";
import { safeError } from "@/lib/reports";

export const runtime = "nodejs";

async function requireUser() {
  const session = await getServerSession(getAuthOptions());
  return session?.user?.id ?? null;
}

async function limited(userId: string) {
  const rl = await rateLimit(`roles:${userId}`, { limit: 60, windowMs: 60 * 60 * 1000 });
  return rl.ok
    ? null
    : NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
}

/** GET /api/roles -> CustomRole[] ({ id, name, requirements: Requirement[], createdAt }) */
export async function GET() {
  try {
    const userId = await requireUser();
    if (!userId) return safeError("Unauthorized", 401);
    return NextResponse.json(await listRoles(userId));
  } catch (err) {
    return safeError("Failed to fetch roles", 500, err);
  }
}

/** POST /api/roles { name, requirements: Requirement[] } -> 201 CustomRole | 400 | 409 duplicate | 422 limit */
export async function POST(request: NextRequest) {
  try {
    const userId = await requireUser();
    if (!userId) return safeError("Unauthorized", 401);
    const blocked = await limited(userId);
    if (blocked) return blocked;

    const text = await request.text();
    if (text.length > 32 * 1024) return safeError("Request too large", 413);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return safeError("Invalid JSON", 400);
    }
    const parsed = createRoleBody.safeParse(json);
    if (!parsed.success) return safeError("Invalid role: check name and skill ids", 400);

    const res = await createRole(userId, parsed.data);
    if (!res.ok) {
      return res.reason === "limit"
        ? safeError(`You can save at most ${MAX_ROLES_PER_USER} roles`, 422)
        : safeError("A role with that name already exists", 409);
    }
    return NextResponse.json(res.role, { status: 201 });
  } catch (err) {
    return safeError("Failed to save role", 500, err);
  }
}

/** DELETE /api/roles { id } -> 204 | 404 (owner only) */
export async function DELETE(request: NextRequest) {
  try {
    const userId = await requireUser();
    if (!userId) return safeError("Unauthorized", 401);
    const blocked = await limited(userId);
    if (blocked) return blocked;

    const parsed = deleteRoleBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return safeError("Invalid request", 400);
    const removed = await deleteRole(userId, parsed.data.id);
    return removed ? new NextResponse(null, { status: 204 }) : safeError("Not found", 404);
  } catch (err) {
    return safeError("Failed to delete role", 500, err);
  }
}
