## What and why

## How it was verified

Run from `frontend/`. Tick only what you ran.

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test` (unit + deterministic evals)
- [ ] `npm run format:check`
- [ ] `npm run build && npm run e2e` if UI changed

## Honesty check

- [ ] No generated text can state something the data does not show
- [ ] Scores are still computed by code, not by an LLM
- [ ] UI and docs make no claim that was not run or measured
- [ ] Docs updated if behavior, the API or the rubric changed (`docs/api.md`, `docs/scoring-rubric.md`)
- [ ] `RUBRIC_VERSION` or `PROMPT_VERSION` bumped if the rubric or a prompt changed
- [ ] `CHANGELOG.md` updated under `Unreleased`
