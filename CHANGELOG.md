# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Nothing has been released or tagged yet; everything below is unreleased work on top of the initial commit, finished by 2026-12-19. Items marked "unit tested only" were never run against the live service.

## [Unreleased]

### Added

- **Profile strength rubric v1** (0-100) with per-signal explanations, an `unavailable` list and a `coverage` figure, replacing the "ATS score". Property tests: forks and empty repos never raise the score.
- **Skill model.** A 164-skill taxonomy with exact aliases and word-boundary matching, proficiency 0-4 with confidence, recency decay that never erases real evidence, own-versus-fork weighting, related-skill "adjacent" credit, and extraction from language bytes, topics, text, root files and dependency manifests (manifest parsing unit tested only).
- **Evidence-backed text.** A numbered fact sheet, an LLM layer on Groq `openai/gpt-oss-120b` (prompt `insights.v2`), a deterministic verifier for numbers, names, technologies, titles, superlatives and action verbs, and honest template fallbacks. Verified template bullets top up the model's bullets when fewer than three survive.
- **Role and job-description matching** against role data files (backend, frontend, data-ml, devops, security, mobile); the model only extracts requirements, code computes the score.
- **`GET /api/health`** (database reachability and which optional keys are configured; unit tested only), **profile README and pinned-repo suggestions**, a per-day **contribution heatmap** with longest streak (token path, never run live).
- **Seniority range** with reasons and capped confidence, **repo doctor** with point values from re-running the rubric, **next moves**, README suggestions.
- **Compare two profiles** (`/compare`, `POST /api/compare`), **README badge** (`/api/badge/[username]`), **score history** snapshots and `GET /api/history/[username]`, shareable **`/u/[username]`** page.
- **Accounts and saved reports** (NextAuth, Prisma, Neon Postgres): saved reports with public share links (`/r/[token]`), owner-only report management, custom target roles (`/api/roles`), `/account`, `GET/DELETE /api/me` with typed confirmation and cascade delete, `/privacy` page rendered from typed policy data.
- **Postgres-backed rate limiter** with HMAC-hashed keys, selectable by `RATE_LIMIT_STORE=postgres`.
- **Evaluation harness.** 11 synthetic and 4 real recorded fixtures with hand labels, precision/recall/F1 and role accuracy, adversarial cases, an LLM-as-judge on a second model, results storage, a committed baseline and an F1-drop guard.
- **Tooling.** Vitest (268 tests passing), Playwright with axe-core (22 tests), ESLint, Prettier, GitHub Actions workflows (CI, e2e, nightly LLM eval; never executed), Dependabot config, optional pre-commit hook, Lighthouse script.
- **UI redesign.** Editorial layout from `plan/sampleUI.html` with design tokens, light default and dark toggle, Ctrl/Cmd+K, recent searches, reduced-motion support, print stylesheet, Markdown export, PDF export with a print fallback for non-Latin text.
- Documentation: `docs/` (architecture, API, scoring rubric, evaluation, deployment, security, monitoring, limitations, upgrade plan), `CONTRIBUTING.md`, `CLAUDE.md`, MIT `LICENSE`.

### Changed

- **Seniority recalibrated** to damp stars and forks, count only repositories with sustained work, halve span credit for dormant accounts and widen the range when coverage is low.
- Database moved from SQLite to **Postgres (Neon)** with an init migration; `DIRECT_URL` added for migrations. The Stripe/`Subscription` model was removed. `prisma`, `typescript` and `@types/*` moved to `devDependencies`.
- **Languages are measured by bytes** and sum to 100; forks, archived, empty and template repos are excluded from analysis.
- Activity comes from GitHub's contribution data when a `GITHUB_TOKEN` is set; otherwise it is reported as "not measured" (token path unit tested only).
- Fonts are **self-hosted** (Martian Mono and JetBrains Mono, OFL) instead of fetched from Google.
- First-load JavaScript on `/` dropped from 350 kB to 114 kB (PDF libraries load on demand).
- `next build` now type-checks strictly (`ignoreBuildErrors: false`).
- Environment is validated lazily with Zod; OAuth credentials are optional.
- `NEXT_PUBLIC_SITE_URL` accepts a comma-separated list.
- Prompt `insights.v1` replaced by `insights.v2`.
- The README now describes only what exists and separates live-verified from unit-tested-only claims.

### Fixed

- **Role matching** gave a JavaScript-only profile credit for Java, C, C++, Vue, Express and R through substring matching (audit C-01, C-02); replaced by exact aliases with a regression test.
- Homepage returned **500** when `NEXT_PUBLIC_SITE_URL` held two comma-separated URLs; now parsed tolerantly.
- Every authenticated route returned 500 instead of 401 when OAuth credentials were empty.
- Invalid report tokens returned HTTP 200 (soft 404) because of a root loading boundary; now a real 404.
- `next build` flaked on Google Fonts downloads in 2 of 5 cold builds; fixed by self-hosting.
- Theme toggle's `aria-label` went stale after a click; covered by a real-click test.
- Inline links in body text were told apart by colour only (axe `link-in-text-block`); now underlined. A `/privacy` accessibility finding was also fixed.
- An old, CSS-only account got **zero skills** because recency decay erased real language evidence. Real-profile skill recall rose from 0.79 to 0.92 and F1 from 0.87 to 0.95; precision stayed at 1.0.
- The LLM roadmap suggested unrelated technologies (Docker, ML) to a CSS developer; fixed in prompt `insights.v2`.
- Seniority and roadmap text showed noise ("0 skills...", "Address: ..."); cleaned up.
- The invented skill radar chart, unconditional skills and bullets ("conducted vulnerability assessments"), and the HuggingFace path were removed (audit C-03, C-04, C-15, C-16).

### Security

- Usernames are validated and URL-encoded before use in GitHub paths (S-01); verified live (`../orgs/x` returns 400).
- Per-IP rate limits on public routes, with a Postgres store verified against Neon (10 allowed, then 429 with `Retry-After`; stored keys are 64-character hashes).
- Saved reports are generated on the server; client-supplied report data is rejected with 400 (S-05). Share tokens use `crypto.randomBytes` (S-04).
- Security headers: CSP, `nosniff`, `X-Frame-Options`, referrer and permissions policies, HSTS. The CSP still allows `'unsafe-inline'` scripts; Google font domains were removed from it.
- Generic client errors, `Cache-Control: no-store` on analysis responses, pagination capped at 300 repos, `GITHUB_TOKEN` and `GROQ_API_KEY` kept server-side.
- Prompt-injection defences: delimited data blocks, sanitization, schema-validated output, verifier checks, and a rule that no model output becomes a score (tested with mocks and synthetic live inputs only).
- Known issue, not fixed: `npm audit --omit=dev` reports 13 vulnerabilities (3 critical, 7 high, 3 moderate) including Next 14; see `docs/upgrade-plan.md`.
