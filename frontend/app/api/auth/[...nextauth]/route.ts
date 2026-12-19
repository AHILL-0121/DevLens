import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { getAuthOptions } from "@/lib/auth";

// Route files may only export HTTP handlers. Options are built lazily per request
// so `next build` does not need auth secrets.
type Ctx = { params: { nextauth: string[] } };

function handler(req: NextRequest, ctx: Ctx) {
  return NextAuth(req, ctx, getAuthOptions());
}

export { handler as GET, handler as POST };
