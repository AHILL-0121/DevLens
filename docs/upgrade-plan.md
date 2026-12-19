# Dependency upgrade plan

Status: **plan only. No upgrades have been performed.** Data below comes from `npm outdated` and `npm audit --omit=dev` run in `frontend/` on 2026-12-19. Re-run both before starting; the registry moves.

## Where things stand

`npm audit --omit=dev` reports **13 vulnerabilities: 3 critical, 7 high, 3 moderate** (production dependencies only).

| Package                                          | Severity | Direct?    | Fix                                                        |
| ------------------------------------------------ | -------- | ---------- | ---------------------------------------------------------- |
| `next`                                           | critical | direct     | Only fixed by a semver-major jump (audit points at 16.5.3) |
| `next-auth`                                      | critical | direct     | `npm audit fix` (same major: 4.24.15)                      |
| `jspdf`                                          | critical | direct     | Semver-major (audit points at 4.2.1)                       |
| `axios`                                          | high     | direct     | `npm audit fix` (1.22.0)                                   |
| `dompurify`                                      | high     | via jspdf  | Fixed by the jspdf major                                   |
| `postcss` (nested under next)                    | high     | via next   | Fixed by the next major                                    |
| `form-data`, `lodash`, `nanoid`, `source-map-js` | high     | transitive | `npm audit fix`                                            |
| `fflate`, `follow-redirects`, `uuid`             | moderate | transitive | `npm audit fix`                                            |

The `next` advisories cover several features (Image Optimization, Server Actions, WebSocket upgrades, i18n, rewrites, RSC caching). **This document has not assessed which of them are reachable in DevLens**, which uses none of Image Optimization, Server Actions, i18n or rewrites. Do not read that as "safe": treat the critical flag as real until each advisory is checked. `jspdf` runs in the browser only (dynamic import), but it is flagged critical too.

## Current versus latest

From `npm outdated` (Current is what is installed; Wanted is the newest version allowed by the range in `package.json`).

| Package                    | Current        | Wanted         | Latest  | Gap                          |
| -------------------------- | -------------- | -------------- | ------- | ---------------------------- |
| `next`                     | 14.2.35        | 14.2.35        | 16.5.3  | 2 majors                     |
| `eslint-config-next`       | 14.2.35        | 14.2.35        | 16.5.3  | 2 majors                     |
| `react`, `react-dom`       | 18.3.1         | 18.3.1         | 19.3.1  | 1 major                      |
| `@types/react`, `-dom`     | 18.3.x         | 18.3.x         | 19.3.x  | 1 major                      |
| `@prisma/client`, `prisma` | 5.22.0         | 5.22.0         | 7.10.1  | 2 majors                     |
| `typescript`               | 5.9.3          | 5.9.3          | 7.1.2   | 2 majors                     |
| `eslint`                   | 8.57.1         | 8.57.1         | 10.17.0 | 2 majors                     |
| `tailwindcss`              | 3.4.19         | 3.4.19         | 4.3.5   | 1 major                      |
| `vitest`                   | 2.1.9          | 2.1.9          | 5.1.2   | 3 majors                     |
| `recharts` (unused)        | 2.15.4         | 2.15.4         | 3.11.3  | 1 major                      |
| `lucide-react` (unused)    | 0.263.1        | 0.263.1        | 1.94.0  | very old                     |
| `jspdf`                    | 2.5.2          | 2.5.2          | 4.2.1   | 2 majors                     |
| `date-fns` (unused)        | 2.30.0         | 2.30.0         | 4.4.0   | 2 majors                     |
| `bcryptjs` (unused)        | 2.4.3          | 2.4.3          | 3.0.3   | 1 major                      |
| `@types/node`              | 20.19.35       | 20.19.43       | 26.6.12 | stay on 20 (matches Node 20) |
| `next-auth`                | 4.24.13        | 4.24.15        | 4.24.15 | patch                        |
| `axios`                    | 1.13.6         | 1.22.0         | 1.22.0  | minor                        |
| `autoprefixer`, `postcss`  | 10.4.27, 8.5.8 | 10.7.1, 8.5.35 | same    | minor/patch                  |

Not in the outdated list: `zod` (4.x), `@playwright/test`, `prettier`, `axe-core`, `clsx`, `html2canvas`.

**Unused dependencies.** A search of `app/`, `components/`, `lib/`, `e2e/`, `evals/` and `scripts/` on 2026-12-19 found no import of `recharts`, `lucide-react`, `date-fns`, `bcryptjs`, `html2canvas` or `clsx`. Removing them is cheaper and safer than upgrading them, and removes `html2canvas` from the audit surface. Re-check with a search before deleting (they are not in this task's file ownership, so this plan only recommends it).

## Plan, ordered by risk and by security value

### Step 0. Safe lockfile fixes (effort S, risk low)

`npm audit fix` without `--force`, plus bumping `next-auth` to 4.24.15 and `axios` to 1.22.x within their ranges. This clears the `next-auth` critical, `axios`, and the transitive `form-data`, `lodash`, `nanoid`, `source-map-js`, `fflate`, `follow-redirects` and `uuid` findings.

Verify: `npm run ci`, `npm run build`, `npm run e2e`. The `next-auth` update touches the OAuth state, nonce and PKCE cookie handling, so **the real GitHub sign-in must be tested once** (it has never been tested at all; see [limitations.md](limitations.md)).

Rollback: `git checkout -- frontend/package.json frontend/package-lock.json && npm ci`.

### Step 1. Next.js 14 to 15 or 16 (effort L, risk high, security-critical)

This is the only way to clear the `next` critical and the nested `postcss` finding. Do it as its own branch.

Expect to change:

- **Async request APIs.** `params`, `searchParams`, `cookies()` and `headers()` become promises. Every dynamic route and page here takes `params` synchronously: `app/api/badge/[username]`, `history/[username]`, `reports/[id]`, `reports/public/[token]`, `app/u/[username]` and `app/r/[token]` (pages, `generateMetadata` and the two `opengraph-image.tsx` files). A codemod exists (`npx @next/codemod@latest`) but review the output.
- **Caching defaults.** Next 15 stopped caching `fetch` and GET route handlers by default. DevLens already sets `force-dynamic` on `/u` and `/r` and sends explicit `Cache-Control`, so the effect should be small, but re-verify headers on every route.
- **`next lint`.** The `lint` script uses `next lint --dir ...`. `next lint` is deprecated in 15 and removed in 16, so linting moves to the ESLint CLI. This couples with the ESLint upgrade below.
- **React 19 peer.** Next 15 and later App Router run on React 19. See Step 3.
- **Config.** `experimental.outputFileTracingIncludes` (used to ship `prompts/**`) moved out of `experimental` in 15; confirm prompts still load on a Vercel build. `next.config.js` also sets security headers; re-check the CSP in a production build, since Next's inline-script behaviour can change.
- **Fonts.** `next/font/local` should keep working; check the build.

Verify: `npm run ci`, `npm run build`, full Playwright run, a header check against the CSP and the cache headers in [security.md](security.md), and the live smoke test list in [deployment.md](deployment.md). Remember the OG image routes have never run on Vercel; that is the moment to test them.

Rollback: revert the branch; keep Step 0 merged. Nothing in the database changes.

### Step 2. jspdf 2 to 4 (effort M, risk medium, security-critical)

Clears the `jspdf` critical and `dompurify`. The code is in `lib/pdfGenerator.ts` and is imported dynamically so it does not affect first load. Re-run the Playwright PDF download test and check the non-Latin print fallback. Alternative: drop `jspdf` and `html2canvas` and rely on the print stylesheet; that removes the dependency but changes the feature.

Rollback: revert `package.json`/lockfile and `lib/pdfGenerator.ts`.

### Step 3. React 18 to 19 with types (effort M, risk medium)

Do it together with or right after Step 1. Check `next-auth` v4 (peer range; confirm it declares React 19 support) and any remaining UI dependency (`recharts` and `lucide-react` are unused today) and `@types/react` 19 type changes (`useRef` argument, implicit `children`, `JSX` namespace). Run `tsc` first and fix type errors before runtime testing.

### Step 4. Prisma 5 to 6 or 7 (effort M, risk medium; run against a Neon branch)

Prisma 6 and 7 changed client generation, Node and TypeScript minimums, and (in 7) the generator and driver-adapter model and where connection URLs are configured. Read the upgrade guide for each major, then:

- run `prisma generate` and `prisma migrate diff` to confirm the schema produces no drift against the existing Neon database (the `init` migration is already applied there);
- check `lib/rateLimit.ts`, which uses `$queryRaw` with a tagged template for an `INSERT ... ON CONFLICT`, and `lib/prisma.ts`;
- check that `directUrl` and the `-pooler` URL with `pgbouncer=true` still behave as documented in [deployment.md](deployment.md);
- run the authenticated flows again (reports, roles, `/api/me` delete cascade) against a throwaway Neon branch, not the production database.

Rollback: Prisma upgrades do not change the database unless you also write a migration. Revert the package versions and regenerate the client.

### Step 5. ESLint 8 to 9 or 10 flat config, TypeScript, Vitest (effort M, risk low to medium)

- **ESLint.** v9 uses flat config (`eslint.config.js`); `.eslintrc.json` and `.eslintignore` are replaced. `eslint-config-next` 15 and later ships flat-config support. Do this with Step 1 since `next lint` goes away.
- **TypeScript 5.9 to 7.** Major jump; The 7 line is the one `npm outdated` reports as latest; read its release notes before adopting. Check `tsc` output parity and that `next` and `vitest` tolerate it. Moving to the newest 5.x is a free first step if the 7 line causes trouble.
- **Vitest 2 to 5.** Config is small (`vitest.config.ts`). Re-run all 268 tests and the evals; watch for changed `vi.mock` and snapshot behaviour. Dev only, so security-neutral.

### Step 6. Tailwind 3 to 4 (effort M, risk medium, cosmetic payoff only)

v4 replaces `tailwind.config.js` and the PostCSS plugin with CSS-first configuration and a new `@tailwindcss/postcss` package; some utility names changed. The UI here is mostly hand-written CSS in `app/globals.css` with design tokens, so exposure is smaller than usual, but verify the build output size and both themes with the axe and visual checks. Lowest priority: nothing security-relevant depends on it.

### Step 7. Small and optional (effort S each)

- `recharts`, `lucide-react`, `date-fns`, `bcryptjs`, `html2canvas`, `clsx`: remove if still unused (see above) instead of upgrading.
- Keep `@types/node` on 20 while the runtime is Node 20.

## Suggested sequence

1. Step 0 now.
2. Step 1 plus the ESLint change and React 19 as one tracked branch, tested on a Vercel preview.
3. Step 2 (jspdf).
4. Step 4 (Prisma) on a Neon branch.
5. Everything else opportunistically. Dependabot (`.github/dependabot.yml`) is written but has never run; it will open PRs for minors and patches once the repo is on GitHub.

## What to re-run after every step

`npm run ci`, `npm run build`, `npm run e2e` (production build), `npm audit --omit=dev`, then the post-deploy smoke list in [deployment.md](deployment.md).
