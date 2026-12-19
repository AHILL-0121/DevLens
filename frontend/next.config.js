/** @type {import('next').NextConfig} */

const isDev = process.env.NODE_ENV !== "production";

// Strictest CSP that works with Next 14 without nonces: Next injects inline
// bootstrap scripts, so script-src needs 'unsafe-inline' (and 'unsafe-eval' in dev
// only, for React refresh). Everything else is locked down. Moving to a nonce-based
// CSP needs middleware and forces dynamic rendering; left as a follow-up.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https://avatars.githubusercontent.com",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig = {
  // Lets parallel builds (CI matrix, agents) use separate output dirs.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    remotePatterns: [{ protocol: "https", hostname: "avatars.githubusercontent.com" }],
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  experimental: {
    // lib/insights.ts reads prompts/*.md from disk at runtime; make sure they ship with the API routes.
    outputFileTracingIncludes: { "/api/**": ["./prompts/**"] },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

module.exports = nextConfig;
