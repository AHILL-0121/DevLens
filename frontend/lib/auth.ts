import type { NextAuthOptions } from "next-auth";
import GithubProvider from "next-auth/providers/github";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";

interface GithubProfile {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string;
}

/** True when GitHub OAuth credentials are present (sign-in possible). */
export function isOAuthConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim());
}

// Built lazily so importing this module never needs secrets (next build).
let cached: NextAuthOptions | undefined;

function build(): NextAuthOptions {
  const env = getEnv();
  return {
    adapter: PrismaAdapter(prisma),
    secret: env.NEXTAUTH_SECRET,
    providers: !(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)
      ? []
      : [
          GithubProvider({
            clientId: env.GITHUB_CLIENT_ID,
            clientSecret: env.GITHUB_CLIENT_SECRET,
            authorization: { params: { scope: "read:user user:email" } },
            // Map the GitHub LOGIN (not the display name) onto User.githubUsername.
            profile(profile: GithubProfile) {
              return {
                id: String(profile.id),
                name: profile.name ?? profile.login,
                email: profile.email,
                image: profile.avatar_url,
                githubUsername: profile.login,
              };
            },
          }),
        ],
    // Database sessions: no jwt callback (it would be dead code).
    session: { strategy: "database" },
    callbacks: {
      // Pure read: no DB writes on session access.
      async session({ session, user }) {
        if (session.user) {
          session.user.id = user.id;
          session.user.githubUsername = (user as { githubUsername?: string | null }).githubUsername ?? null;
        }
        return session;
      },
    },
    events: {
      // Runs once per sign-in: keep the login in sync (handles renames / existing users).
      async signIn({ user, account, profile }) {
        if (account?.provider !== "github") return;
        const login = (profile as Partial<GithubProfile> | undefined)?.login;
        if (!login || !user?.id) return;
        try {
          await prisma.user.update({
            where: { id: user.id },
            data: { githubUsername: login },
          });
        } catch (err) {
          // e.g. unique collision after a login rename/transfer; never block sign-in.
          console.error("Failed to sync githubUsername on sign-in");
          if (process.env.NODE_ENV !== "production") console.error(err);
        }
      },
    },
    pages: { signIn: "/auth/signin", error: "/auth/error" },
  };
}

export function getAuthOptions(): NextAuthOptions {
  return (cached ??= build());
}
