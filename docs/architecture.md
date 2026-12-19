# Architecture

## Data flow

```
POST /api/analyze {username}
  -> rate limit (per IP, 10/min)        lib/rateLimit.ts
  -> zod username check                 lib/validation.ts  (GitHub login rules)
  -> runAnalysis(username)              lib/analysisService.ts
       cache hit (1 h, 200 entries, per instance)  -> reuse the whole bundle
       else:
       fetchGitHubData                  lib/github.ts   REST; GraphQL contributions only when GITHUB_TOKEN is set
       analyzeProfile                   lib/analyzer.ts languages, skill model, profile strength
       estimateSeniority                lib/seniority.ts
       buildFactSheet                   lib/facts.ts    numbered facts F1..Fn, each with sources
  -> recordSnapshotFromAnalysis         lib/history.ts  (needs DATABASE_URL; at most one per username per 6 h; never throws)
  -> generateInsights                   lib/insights.ts
       LLM (Groq) if configured         lib/llm.ts, prompts/insights.v2.md
       verifyClaim on every claim       lib/verifier.ts deterministic; unsupported claims are dropped
       top-up / fallback                see "Facts, insights, verifier" below
  -> JSON report -> lib/viewModel.ts -> components/*
```

`analysisService` is shared by every route that needs an analysis (`/api/analyze`, `/api/match`, `/api/compare`, `/api/badge`, `POST /api/reports`, the `/u/[username]` page), so a repeated lookup within an hour spends no GitHub quota. The cache is a `Map` in server memory: per instance, lost on cold start, evicting the oldest entry at 200.

Other routes built on the same bundle:

- `POST /api/match` extracts requirements from a job description (rule based, or the LLM when configured), then `lib/jdMatch.ts` computes the score in code.
- `POST /api/compare` runs two analyses and `lib/compare.ts` builds a deterministic side-by-side with plain-language differences.
- `GET /api/badge/[username]` renders an SVG from the strength total.

## Facts, insights, verifier

1. The engine produces a **fact sheet**: typed facts (`profile`, `repo`, `language`, `skill`, `role`, `activity`, `strength`, `caveat`) with ids `F1..Fn`. Every number in a fact appears in its `values`. Free-form repo descriptions are not placed in fact text. Caveat facts describe missing data.
2. `generateInsights` sanitizes the facts (at most 60) and, if a model is configured and the facts are enough, asks it for JSON: resume bullets, a headline, an about paragraph and a roadmap, each with `cites` pointing at fact ids. Output is Zod validated. The prompt version (`insights.v2`) is part of the LLM cache key and is stored on every report.
3. **The verifier** (`verifyClaim`) checks each claim against the facts it cites: numbers, proper names, technology terms, job-title claims, superlatives and action verbs. Failing claims are dropped and counted in `droppedClaims`.
4. If no model bullet survives, the whole result is template text with a `fallbackReason`. If some survive but fewer than three, verified template bullets are added to reach three (`toppedUp` counts them) and each bullet carries a `source` of `llm` or `template`. A headline or about paragraph that fails verification is replaced by a template version, never shown unverified.
5. With no key, a timeout, an HTTP error or an open circuit breaker the same template path runs, so the app always returns something truthful.

The LLM client (`lib/llm.ts`) has a request timeout, retries that honour `retry-after`, a circuit breaker, a switch from strict `json_schema` to `json_object` when the provider rejects the schema, and per-call metrics. Results are cached by a hash of the facts, prompt version and model (in memory, 24 h, 500 entries).

## Snapshots and history

Each analyze or saved-report call may write a `ProfileSnapshot` (username lowercased, total, component points, top skills, rubric version), deduplicated within 6 hours. `GET /api/history/[username]` returns up to 100 points oldest first plus the delta from the previous point, and suppresses the delta when the rubric version changed. Snapshots are retained 12 months by `cleanupSnapshots`, which must be scheduled externally (nothing calls it yet).

## Saved reports

`POST /api/reports` accepts only `{githubUsername, isPublic, note}`. The snapshot is generated on the server by `generateReportServerSide`, never taken from the client. Public reports resolve at `/r/[token]` and `/api/reports/public/[token]`; private reports and bad tokens both give a 404.

## Key design decisions

- **Determinism first.** The score, skills, seniority and match percentages are pure functions of GitHub data (plus `now`). They are unit tested and covered by fixtures.
- **LLM is a phrasing layer.** It receives a sanitized fact sheet and returns claims that cite fact ids. It never chooses a number.
- **Honest fallbacks and labels.** The UI says whether a line came from a model or a template.
- **One view-model boundary.** `lib/viewModel.ts` is the only code that knows the API shape; components consume `ReportViewModel`.
- **Lazy env validation.** `lib/env.ts` validates only when auth options are built, so `next build` and anonymous analysis need no secrets.

## Persistence

Prisma + PostgreSQL (Neon). Models: NextAuth tables (`Account`, `Session`, `User`, `VerificationToken`), `Report`, `RateLimitBucket`, `ProfileSnapshot`, `CustomRole`. See `frontend/prisma/schema.prisma`. Anonymous analysis needs no database unless `RATE_LIMIT_STORE=postgres`; history is skipped without `DATABASE_URL`.

## Front end

Next.js 14 App Router. Design tokens and the theme (light default, dark toggle) live in `app/globals.css`; fonts are self-hosted from `app/fonts` through `next/font/local`. The home page loads about 114 kB of first-load JavaScript as of the last build; PDF libraries load by dynamic import on click.

## Q-07: should `frontend/` be flattened to the repo root?

Recommendation: **keep it.** `frontend/` is the Next.js app root (Vercel "Root Directory"), and the repo root holds repo-level concerns (docs, CI, hooks, license). Rename it (for example to `web/` or `app/`) only if a second deployable such as a backend appears. Flattening would force moving the CI `working-directory`, Vercel settings and every doc path for no functional gain. Nothing was moved.
