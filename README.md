# DevLens

Paste a GitHub username. DevLens reads that person's **public** repositories, computes a profile-strength score with fixed rules, and writes a short summary in which every claim names the repository or metric it came from.

It does not read private repositories or private contributions, and it does not claim to predict hiring outcomes.

## What it does

- **Profile strength (0-100, rubric v1).** Computed by code from data GitHub returns. No model picks the number. See [docs/scoring-rubric.md](docs/scoring-rubric.md).
- **Evidence-backed text.** Resume-style bullets, a headline, an about paragraph and a roadmap. Each sentence cites fact ids; a deterministic verifier drops any sentence that adds a number, name, technology, title or superlative that the cited facts do not support.
- **Honest labelling.** Text is attributed to a model only when a model actually produced it. Lines from templates are labelled as template output (prompt version `insights.v2`).
- **Skills with evidence.** A skill appears only if repositories back it.
- **Role and job-description matching.** `POST /api/match` extracts requirements from a pasted job description (rules, or the LLM when a key is set) and the match score is computed by code.
- **Seniority range.** A hedged range with reasons, built from public signals. It is a heuristic, not a verdict; see [docs/limitations.md](docs/limitations.md).
- **Profile README and pinned-repo suggestions.** Deterministic, built from real repository data, with reasons that cite real numbers.
- **Repo doctor and next moves.** Per-repo missing items with point values computed by re-running the rubric.
- **Compare two profiles** (`/compare`), a **README badge** (`/api/badge/[username]`), a **shareable page** (`/u/[username]`) and a **score history** endpoint.
- **Saved and shared reports** (optional; needs GitHub OAuth credentials and a database). Private by default; a share link exists only if you make a report public.
- **Light and dark theme, Ctrl/Cmd+K to focus the input, reduced-motion support, copy and Markdown export, PDF export.**

Anonymous analysis (no sign-in) is supported. Sign-in is optional and is only needed for saved reports, custom roles and the account page.

## Verification status

"Unit tested" means Vitest with mocks. "Live" means it was run against the real service on 2026-12-19 and the result checked. Nothing is claimed beyond this table.

| Area                                                                                       | Status                                                                                                                                                      |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scoring, skill model, verifier, rate limiter, validation, seniority                        | Unit tested (Vitest). Last full run: 268 passed, 2 skipped (live Groq tests skip without a key)                                                             |
| Skill extraction and role ranking                                                          | Deterministic eval against 11 synthetic and 4 real recorded profiles, run in `npm test`                                                                     |
| Browser smoke tests, theme, keyboard, reduced motion, axe                                  | Playwright against a production build with the API mocked. Last run: 22 passed (Edge)                                                                       |
| Live GitHub API (unauthenticated)                                                          | **Live.** analyze, compare, match, badge, history and `/u/octocat` returned 200                                                                             |
| Groq (`openai/gpt-oss-120b`)                                                               | **Live.** Strict JSON-schema mode and the `json_object` fallback worked; the free tier returned HTTP 429 under parallel load                                |
| `GET /api/health`                                                                          | Unit tested only; not run against a deployment                                                                                                              |
| Neon Postgres, saved reports, custom roles, history, account delete, Postgres rate limiter | **Live.** Exercised with a test user and session seeded directly in the database; test rows removed afterwards                                              |
| GitHub OAuth sign-in round trip                                                            | **Not run.** No OAuth app credentials were available. The code path is written but untested                                                                 |
| Authenticated GitHub (GraphQL contributions, commits/PRs/reviews)                          | **Not run.** No `GITHUB_TOKEN` was available. Written and unit tested only                                                                                  |
| OG image routes                                                                            | **Not verified locally** (a `@vercel/og` file-path bug on Windows). Expected to work on Vercel/Linux, unconfirmed                                           |
| PDF export                                                                                 | Covered by a Playwright download test with the API mocked; not clicked by hand                                                                              |
| GitHub Actions workflows, Vercel deployment                                                | **Never executed**                                                                                                                                          |
| Lighthouse                                                                                 | Run once on a local production build in Edge: `/` desktop 100/100/100/100, mobile 97/100/100/100. Scores vary by machine; run `npm run lighthouse` yourself |

Skill precision and recall are measured against hand-labelled data: synthetic fixtures (P 0.959 / R 0.975 / F1 0.965) and four real accounts recorded without a token, so primary-language data only (P 1.000 / R 0.917 / F1 0.950). Four profiles is a small sample. Details in [docs/evaluation.md](docs/evaluation.md).

Everything the score cannot see, and every known weak spot, is listed in [docs/limitations.md](docs/limitations.md).

## Architecture

```
Browser (Next.js App Router, React)
   |  POST /api/analyze {username}     POST /api/match {username, jobDescription}
   |  POST /api/compare {a, b}         GET /api/badge/[username]
   v
Route handlers  --- zod validation, per-IP rate limit
   |
   v
analysisService (in-memory cache, 1 h)
   |-- lib/github.ts           REST (+ GraphQL when a token is set)  --> api.github.com
   |-- lib/analyzer.ts         languages, skill model (deterministic)
   |-- lib/profileStrength.ts  rubric v1 (deterministic)
   |-- lib/seniority.ts        hedged seniority range
   |-- lib/facts.ts            numbered fact sheet
   v
lib/insights.ts --> lib/llm.ts (Groq, openai/gpt-oss-120b) --> lib/verifier.ts
   |                  no key / failure => template text      drops unsupported claims
   v
JSON report --> lib/viewModel.ts --> React components

Optional: NextAuth (GitHub OAuth) + Prisma + Neon Postgres for sign-in, saved reports,
custom roles, score history and a shared rate-limit store
```

More detail in [docs/architecture.md](docs/architecture.md). Every route is documented in [docs/api.md](docs/api.md).

## Setup

Requirements: Node 20, npm. Run everything from `frontend/`.

```bash
cd frontend
npm ci
cp .env.local.example .env.local   # then fill in the values below
npx prisma migrate deploy          # only if you use a database (sign-in, saved reports, history)
npm run dev                        # http://localhost:3000
```

Anonymous analysis (`/api/analyze`, `/api/match`, `/api/compare`, `/api/badge`, `/u/[username]`) needs **no environment variables at all**. `lib/env.ts` validates `NEXTAUTH_SECRET` (16+ characters) and `DATABASE_URL` only when NextAuth options are built, that is, on `/api/auth/*` and on every route that checks the session. Those routes and the Postgres-backed features need a reachable database.

| Variable                                   | Required?                         | Needed for                                                                                                                     | Where to get it                                                                                      |
| ------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `NEXTAUTH_SECRET`                          | For sign-in and account routes    | Session signing; checked by `lib/env.ts`                                                                                       | `openssl rand -base64 32`                                                                            |
| `DATABASE_URL`                             | For any database feature          | Saved reports, sessions, history, custom roles, Postgres rate limiter                                                          | Neon dashboard, pooled connection string (host contains `-pooler`)                                   |
| `DIRECT_URL`                               | For migrations                    | `prisma migrate`. The Prisma datasource declares it                                                                            | Neon direct (non-pooled) connection string                                                           |
| `NEXTAUTH_URL`                             | Recommended                       | Sign-in redirects. Also the fallback for the site URL                                                                          | `http://localhost:3000` locally; your domain in production                                           |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | **Optional**                      | Sign-in. Without both, sign-in is unavailable (the sign-in page says so) and analysis still works                              | GitHub, Settings, Developer settings, OAuth Apps. Callback `{NEXTAUTH_URL}/api/auth/callback/github` |
| `GITHUB_TOKEN`                             | Optional, strongly recommended    | 5000 requests/hour instead of 60; unlocks commits, PRs, reviews, the contribution calendar and language bytes for all repos    | A fine-grained personal access token with no extra permissions is enough for public data             |
| `GROQ_API_KEY`                             | Optional                          | Model-written text. Without it the app uses template text                                                                      | console.groq.com, API keys                                                                           |
| `LLM_MODEL`, `LLM_TIMEOUT_MS`              | Optional                          | Default `openai/gpt-oss-120b` and 15000 ms (max 60000)                                                                         |                                                                                                      |
| `LLM_JUDGE_MODEL`                          | Optional                          | A different model used as judge in the live eval only                                                                          | Any Groq model id                                                                                    |
| `RATE_LIMIT_STORE`                         | Set to `postgres` in production   | `memory` (default) is per instance. `postgres` shares limits across serverless instances                                       |                                                                                                      |
| `IP_HASH_SECRET`                           | Set in production with `postgres` | HMAC key for rate-limit keys so raw IPs are never stored. Falls back to `NEXTAUTH_SECRET` if unset                             | `openssl rand -base64 32`                                                                            |
| `NEXT_PUBLIC_SITE_URL`                     | Recommended                       | Absolute URLs for OG images, sitemap, robots. May be a comma-separated list; production uses the first non-localhost https one | Your public URL                                                                                      |

Without `GITHUB_TOKEN`, GitHub allows 60 requests per hour per server IP. One analysis of an account with many repositories can use a large share of that. With a token, the report includes contribution data and the score's activity signals; without it those signals are listed as "not measured".

## Commands

Run from `frontend/`. Every command below exists in `frontend/package.json`.

| Command                             | What it does                                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                       | Dev server                                                                                                                |
| `npm run build` / `npm start`       | Production build / serve                                                                                                  |
| `npm test`                          | Unit tests plus deterministic evals (no network)                                                                          |
| `npm run eval`                      | Only `evals/` (add `GROQ_API_KEY` to also run the live LLM evals)                                                         |
| `npm run typecheck`                 | `tsc --noEmit`                                                                                                            |
| `npm run lint` / `npm run lint:fix` | ESLint via `next lint` (non-interactive)                                                                                  |
| `npm run format:check`              | Prettier check on config files, e2e, scripts, `docs/`, README, CONTRIBUTING and CLAUDE.md                                 |
| `npm run e2e`                       | Playwright smoke and axe tests. Needs `npm run build` first (or `E2E_DEV=1`). Uses installed Edge locally, Chromium in CI |
| `npm run lighthouse`                | Lighthouse on a running server (default `http://127.0.0.1:3333`)                                                          |
| `npm run ci`                        | typecheck, lint, tests, format check                                                                                      |
| `npm run validate:ci`               | Validate the GitHub Actions YAML files                                                                                    |
| `npm run hooks`                     | Install the optional pre-commit hook                                                                                      |

### Git hooks (optional)

```bash
git config core.hooksPath .githooks
```

The pre-commit hook runs prettier and eslint on staged files. `DEVLENS_HOOK_TYPECHECK=1` adds `tsc`.

## Deployment (Vercel + Neon)

1. Create a Neon project; copy the pooled and direct connection strings.
2. Optional: create a GitHub OAuth app with callback `https://YOUR_DOMAIN/api/auth/callback/github`.
3. Import the repo into Vercel with **Root Directory = `frontend`**.
4. Set the environment variables above. Set the build command to `prisma migrate deploy && next build`.
5. Deploy, then run the smoke tests in [docs/deployment.md](docs/deployment.md).

This path has **not been exercised against a live Vercel account**. The Neon half (migration, queries, rate limiter) was exercised from a local machine. See [docs/deployment.md](docs/deployment.md).

## Limitations

The short version. The full list is in [docs/limitations.md](docs/limitations.md).

- Public data only. Private repos and private contributions are invisible, so scores are lower bounds for people who work mostly in private.
- Without `GITHUB_TOKEN`: 60 GitHub requests/hour per server IP, and no contribution, pull request or review data.
- At most 300 repositories are analyzed (most recently pushed); the report says when it truncates. README/tests/CI checks run for the eight most recently pushed repositories only.
- Analysis cache (1 h) and LLM cache are in memory, per server instance. On serverless they reset on cold start.
- The rate limiter is per IP, best effort. With `RATE_LIMIT_STORE=postgres` instances share it. It fails open if the store errors.
- The score reflects public GitHub signals, not skill. It is not an applicant-tracking-system score. The seniority range is a heuristic that has not been calibrated against real outcomes.
- The raw model output is not always grounded: in one small live sample 10 of 15 claims (66.7%) were. The verifier removes the rest before display.
- Groq's free tier returns 429 under load; the app then shows template text.
- The Content-Security-Policy allows inline scripts (Next 14 without nonces). See [docs/security.md](docs/security.md).
- Dependencies are behind: `npm audit --omit=dev` reports 13 vulnerabilities, including Next 14. See [docs/upgrade-plan.md](docs/upgrade-plan.md).

## Project layout

```
frontend/
  app/            routes, API handlers, layout, global CSS, self-hosted fonts (app/fonts)
  components/     report UI
  data/           skill taxonomy (skills.json) and role definitions
  lib/            github, analyzer, scoring, facts, insights, llm, verifier, rate limit
  prompts/        versioned system prompts
  prisma/         schema and migrations
  evals/          deterministic skill/role eval + optional live LLM evals
  fixtures/       synthetic and real recorded GitHub-shaped profiles with hand-labelled expectations
  e2e/            Playwright tests
  scripts/        lighthouse, hooks, yaml validation
docs/             architecture, api, rubric, evaluation, deployment, security, monitoring, limitations, upgrade plan
.github/          CI workflows, Dependabot, PR template
.githooks/        optional pre-commit
```

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md), [CLAUDE.md](CLAUDE.md) and [CHANGELOG.md](CHANGELOG.md). MIT, see [LICENSE](LICENSE).
