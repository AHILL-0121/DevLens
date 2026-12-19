/**
 * Resolve the public site origin from env, tolerantly.
 * NEXT_PUBLIC_SITE_URL may hold several comma/space-separated origins (e.g. local + deployed);
 * invalid values must never crash rendering. In production the first non-localhost https origin wins,
 * otherwise the first valid http(s) origin. Falls back to http://localhost:3000.
 */
export function pickSiteUrl(raw: string | undefined | null, production = false): string | undefined {
  if (!raw) return undefined;
  const origins: URL[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part) continue;
    try {
      const u = new URL(part);
      if (u.protocol === "http:" || u.protocol === "https:") origins.push(u);
    } catch {
      /* ignore invalid entries */
    }
  }
  if (origins.length === 0) return undefined;
  const isLocal = (u: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  const best = production
    ? (origins.find((u) => u.protocol === "https:" && !isLocal(u)) ?? origins[0])
    : origins[0];
  return best.origin;
}

// Direct property access so Next can inline NEXT_PUBLIC_SITE_URL into client bundles.
export function getSiteUrl(): string {
  const production = process.env.NODE_ENV === "production";
  return (
    pickSiteUrl(process.env.NEXT_PUBLIC_SITE_URL, production) ??
    pickSiteUrl(process.env.NEXTAUTH_URL, production) ??
    "http://localhost:3000"
  );
}
