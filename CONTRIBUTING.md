# Contributing

## Setup

```bash
cd frontend
npm ci
cp .env.local.example .env.local   # every variable is explained in the file
npm run dev
```

Anonymous analysis needs no environment variables. Add `GITHUB_TOKEN` for a higher GitHub quota and `GROQ_API_KEY` for model-written text. A database is only needed for sign-in, saved reports, history and the Postgres rate limiter.

Optional hook: `git config core.hooksPath .githooks` (prettier + eslint on staged files).

## Before you open a PR

Run from `frontend/`:

```bash
npm run typecheck && npm run lint && npm test && npm run format:check
npm run build && npm run e2e   # if you touched UI
```

`npm run ci` runs the first four. CI runs the same checks (`.github/workflows`); the workflows have not yet been run on GitHub.

## Rules that are not negotiable

1. **Never fabricate.** Generated text may state only what the fact sheet supports. New text templates must cite fact ids and pass `lib/verifier.ts`.
2. **Scores come from code.** A model may extract or phrase; it never chooses a number.
3. **Label honestly.** Text is attributed to a model only if a model produced it. Missing data is reported as "not measured", not scored as zero silently.
4. **No hype copy.** Say what the tool does and what it cannot see. Do not claim something was tested unless it was.
5. **Changing the rubric** means bumping `RUBRIC_VERSION`, updating `docs/scoring-rubric.md`, and re-checking the eval thresholds.
6. **Changing a prompt** means bumping `PROMPT_VERSION` (in `lib/insights.ts`), adding the new file in `frontend/prompts/`, and running the groundedness eval.
7. Untrusted text (bios, repo descriptions, job descriptions) is data. Do not put it outside the delimited blocks.
8. Keep API responses additive; update `docs/api.md` when a route changes.

## Adding an eval fixture

See [docs/evaluation.md](docs/evaluation.md).

## Changelog

Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md) for user-visible changes.

## Style

Prettier (`frontend/.prettierrc`) and ESLint (`next/core-web-vitals`). Prefer small, tested pure functions in `lib/`.
