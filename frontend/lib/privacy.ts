import crypto from "crypto";

/**
 * Privacy facts, rendered at /privacy. Keep this in sync with the code: every
 * statement here maps to something implemented (see schema.prisma, lib/rateLimit.ts,
 * lib/history.ts, DELETE /api/me).
 */
export interface PrivacyPolicy {
  updated: string;
  collected: { item: string; purpose: string }[];
  notCollected: string[];
  thirdParties: { name: string; receives: string; purpose: string }[];
  retention: { item: string; period: string }[];
  deletion: { route: string; method: "DELETE"; body: { confirm: "DELETE" }; description: string };
}

export const PRIVACY_POLICY: PrivacyPolicy = {
  updated: "2026-12-19",
  collected: [
    {
      item: "GitHub OAuth profile (login, display name, email, avatar) when you sign in",
      purpose: "Authentication and showing your saved reports",
    },
    {
      item: "Saved reports (a snapshot of the analysis you chose to save, your note, public/private flag)",
      purpose: "Your report history and optional share links",
    },
    {
      item: "Profile snapshots (username, profile-strength score, component scores, top skills, timestamp)",
      purpose: "Score history and trend charts. Derived from public GitHub data only",
    },
    { item: "Saved custom target roles", purpose: "Matching your profile against roles you defined" },
    {
      item: "Rate-limit keys: an HMAC-SHA256 of your IP address (with a server secret), never the raw IP",
      purpose: "Abuse prevention",
    },
    {
      item: "Server logs (request errors, timing; no request bodies, no tokens)",
      purpose: "Operating and debugging the service",
    },
  ],
  notCollected: [
    "No tracking, advertising or analytics cookies. The only cookies are the sign-in session cookie and the theme preference.",
    "No raw IP addresses are stored in the database.",
    "No private repositories: DevLens reads public GitHub data only.",
    "No data is sold or shared for advertising.",
  ],
  thirdParties: [
    {
      name: "GitHub API",
      receives: "The public username you analyze; OAuth sign-in",
      purpose: "Source of public profile and repository data",
    },
    {
      name: "Groq",
      receives: "A numbered sheet of facts derived from public repository data (no email, no tokens)",
      purpose: "Generating resume bullets and summaries (optional; template fallback when unavailable)",
    },
    { name: "Neon", receives: "All stored data listed above", purpose: "PostgreSQL hosting" },
    { name: "Vercel", receives: "Requests and standard hosting logs", purpose: "Application hosting" },
  ],
  retention: [
    { item: "Profile snapshots", period: "12 months" },
    { item: "Rate-limit buckets", period: "24 hours" },
    { item: "Saved reports and custom roles", period: "Until you delete them or delete your account" },
    { item: "Account data and sessions", period: "Until you delete your account" },
  ],
  deletion: {
    route: "/api/me",
    method: "DELETE",
    body: { confirm: "DELETE" },
    description:
      "Signed-in users can delete their account. This removes the user record, sessions, linked accounts, saved reports, custom roles and snapshots tied to the account.",
  },
};

export const SNAPSHOT_RETENTION_DAYS = 365;
export const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

function hashSecret(): string {
  const secret = process.env.IP_HASH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  // A fixed fallback would make persisted rate-limit keys reversible by anyone who reads the source.
  if (process.env.NODE_ENV === "production") {
    throw new Error("IP_HASH_SECRET (or NEXTAUTH_SECRET) must be set in production to hash rate-limit keys");
  }
  return "devlens-dev-only-secret";
}

/** HMAC-SHA256 hex digest; used so raw IPs are never persisted as rate-limit keys. */
export function hashKey(value: string, secret: string = hashSecret()): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}
