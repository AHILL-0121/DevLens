# CLAUDE.md

Guidance for AI coding agents working in this repository. Humans: see [CONTRIBUTING.md](CONTRIBUTING.md).

## What this is

DevLens analyzes a public GitHub profile and reports a profile-strength score, evidence-backed skills and short text in which every claim cites a fact. Next.js 14 App Router app in `frontend/`; docs in `docs/`; plans in `plan/` (not tracked).

## Commands (run from `frontend/`)

```bash
npm ci                 # install (postinstall runs prisma generate)
npm run dev            # dev server on :3000
npm run typecheck      # tsc --noEmit
npm run lint           # next lint, non-interactive
npm test               # vitest: unit tests + deterministic evals, no network
npm run eval           # only evals/
npm run build          # strict types; no network needed (fonts are self-hosted)
npm run e2e            # Playwright; needs a production build first
npm run format:check   # prettier on config, e2e, scripts, docs and root markdown
npm run ci             # typecheck + lint + test + format:check
```

Only commands that exist in `frontend/package.json` should be documented or suggested.

## Rules that must not be broken

1. **Never fabricate.** Generated text may only state what the fact sheet supports. Text must cite fact ids and pass `lib/verifier.ts`. Never add a template that asserts something unconditionally (for example "conducted vulnerability assessments").
2. **The score is computed by code, never by the LLM.** The model may extract or phrase; it never chooses a number. Profile strength, skill levels, role and job-description match scores and the seniority range are deterministic.
3. **Label honestly.** Text is attributed to a model only if a model produced it. Template output says so. Missing data is "not measured", not a silent zero.
4. **No hype copy.** No "AI-powered", "unlock", "supercharge" or unsupported superlatives in UI text or docs. Do not claim anything was verified unless it was run.
5. **Untrusted text is data.** Bios, repo descriptions and job descriptions go only inside delimited data blocks (`lib/llm/prompts.ts`), sanitized and truncated.
6. **Changing the rubric** means bumping `RUBRIC_VERSION` in `lib/profileStrength.ts`, updating `docs/scoring-rubric.md` and re-checking eval thresholds. **Changing a prompt** means bumping `PROMPT_VERSION` in `lib/insights.ts` and adding a file under `prompts/`.
7. **Secrets** never go in code, logs, docs or commits. Do not open `.env.local`. `GITHUB_TOKEN` and `GROQ_API_KEY` are server-side only.
8. Do not weaken a test or an eval threshold to make it pass; fix the engine or justify the label.

## Layout

- `frontend/lib/` engine: `github`, `analyzer`, `skillModel`, `profileStrength`, `seniority`, `facts`, `insights`, `llm`, `verifier`, `rateLimit`, `analysisService` (shared cache).
- `frontend/app/api/` route handlers (see `docs/api.md`); `frontend/components/` UI; `frontend/prompts/` versioned prompts.
- `frontend/evals/` and `frontend/fixtures/` evaluation; `frontend/e2e/` Playwright.

## Style

Prettier (`frontend/.prettierrc`) and ESLint (`next/core-web-vitals`). Prefer small, tested pure functions in `lib/`. Keep API fields additive. Windows is a supported dev platform; use forward slashes in docs.
