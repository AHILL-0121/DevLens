# API reference

Derived from the route files in `frontend/app/api/**` and the schemas in `frontend/lib/validation.ts` and `frontend/lib/customRoles.ts`. If a route and this page disagree, the route is right; please fix the page.

Conventions:

- All bodies are JSON. Errors look like `{ "error": "message" }`. Client-facing messages are generic; details are logged server-side only.
- A GitHub username must match `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$` (`usernameSchema`, trimmed).
- Rate limits are per client IP (first `x-forwarded-for` entry, then `x-real-ip`) for anonymous routes and per user id for signed-in routes. The default store is in memory (per server instance); with `RATE_LIMIT_STORE=postgres` the counters are shared and keys are stored as HMAC hashes. The limiter fails open if its store errors. See [security.md](security.md).
- "Auth" means a NextAuth database session cookie. Unauthenticated calls to a protected route return `401`.
- `maxDuration = 30` seconds is set on analyze, match, compare, badge and reports (POST).

## Summary

| Route                         | Method             | Auth | Rate limit                |
| ----------------------------- | ------------------ | ---- | ------------------------- |
| `/api/analyze`                | POST               | no   | 10 / min / IP             |
| `/api/analyze`                | GET                | no   | none (status message)     |
| `/api/match`                  | POST               | no   | 10 / min / IP             |
| `/api/compare`                | POST               | no   | 5 / min / IP              |
| `/api/badge/[username]`       | GET                | no   | 30 / min / IP             |
| `/api/history/[username]`     | GET                | no   | 30 / min / IP             |
| `/api/reports`                | GET                | yes  | none                      |
| `/api/reports`                | POST               | yes  | 20 / hour / user          |
| `/api/reports/[id]`           | GET, PATCH, DELETE | yes  | none                      |
| `/api/reports/public/[token]` | GET                | no   | none                      |
| `/api/roles`                  | GET                | yes  | none                      |
| `/api/roles`                  | POST, DELETE       | yes  | 60 / hour / user (shared) |
| `/api/me`                     | GET                | yes  | none                      |
| `/api/me`                     | DELETE             | yes  | 5 / hour / user           |
| `/api/auth/*`                 | GET, POST          | n/a  | none (NextAuth)           |
| `/api/health`                 | GET                | no   | none                      |

## POST /api/analyze

Body: `{ "username": string }`. Unknown extra keys are ignored.

`200` with `Cache-Control: no-store`. Fields:

| Field               | Description                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generatedAt`       | ISO time the analysis bundle was built (cached up to 1 h per server instance)                                                                                                                                                                                                                                                               |
| `user`              | GitHub user object as returned by GitHub                                                                                                                                                                                                                                                                                                    |
| `analysis`          | Repo partition counts, language distribution, totals, `contributions` (without `days`), `dataNotes`, `truncated`                                                                                                                                                                                                                            |
| `roles`             | Object keyed by role id (`backend`, `frontend`, `data-ml`, `devops`, `security`, `mobile`) with the match for each                                                                                                                                                                                                                          |
| `stats`             | `{ label, value, detail? }[]` for the stat strip                                                                                                                                                                                                                                                                                            |
| `profileStrength`   | `{ rubricVersion, total, label, components[], explanations[], unavailable[], coverage, max: 100 }`. See [scoring-rubric.md](scoring-rubric.md)                                                                                                                                                                                              |
| `languages`         | `{ name, pct }[]`, largest first. `languagesBasis` is `"by bytes"` or `"share of repos"`                                                                                                                                                                                                                                                    |
| `repos`             | Up to 6 top repos by stars: `name, url, description, stars, language, pushedAt, quality (0-100), hygiene[], fixFirst?`                                                                                                                                                                                                                      |
| `skills`            | Up to 24 non-adjacent skills: `{ name, proficiency (0-4), evidence: string[] }`                                                                                                                                                                                                                                                             |
| `contributions`     | 12-month contribution stats (`totalCommits`, `totalPullRequests`, `totalReviews`, `totalIssues`, `totalContributions`, `activeDays`, `longestStreak`, and per-day `days: { date, count }[]` for the heatmap), or `null` when no `GITHUB_TOKEN` is configured or the GraphQL call failed. Written but never run against the live GraphQL API |
| `insights`          | `bullets[] ({ text, cites[], source: "llm" \| "template" })`, `toppedUp` (number of verified template bullets added because fewer than three model bullets survived), `linkedinHeadline`, `about`, `roadmap[]`, `mode` (`"llm"` or `"template"`), `model`, `promptVersion`, `fallbackReason?`, `droppedClaims`                              |
| `seniority`         | `{ range, reasons[], confidence: "low" \| "medium" }`. A hedged estimate                                                                                                                                                                                                                                                                    |
| `profileReadme`     | `{ repoName, exists: boolean \| null, suggestions[] }`. `exists` is `null` when the repo list was truncated and absence cannot be shown. Deterministic; no model involved                                                                                                                                                                   |
| `pinnedSuggestions` | Up to 6 `{ name, url, reason }`; each reason cites real numbers from the data                                                                                                                                                                                                                                                               |
| `repoDoctor`        | One entry per top repo: `{ name, url, expectedPointsAll, missing[] ({ id, label, action, points }) }`. Items whose files were not scanned are never reported missing                                                                                                                                                                        |
| `nextMoves`         | `{ text, points, kind: "repo" \| "profile", repo?, url? }[]`. `points` is the real score delta from re-running the rubric                                                                                                                                                                                                                   |
| `reachable`         | Score if every listed next move were done, capped at 100                                                                                                                                                                                                                                                                                    |
| `facts`             | `{ id, text }[]`, the fact sheet the insights cite                                                                                                                                                                                                                                                                                          |
| `notes`             | Human-readable data caveats, including "Not measured: ..."                                                                                                                                                                                                                                                                                  |
| `truncated`         | `true` when the account had more than 300 repositories                                                                                                                                                                                                                                                                                      |

Status codes: `400` invalid username, `404` unknown user, `429` rate limited (this app's limiter, with `Retry-After`) or GitHub's rate limit reached, `502` GitHub unavailable, `500` anything else.

Side effect: when `DATABASE_URL` is set, a profile snapshot is stored (at most one per username per 6 hours). It never fails the request.

`GET /api/analyze` returns `{ message, endpoints }` and is only a liveness note.

## POST /api/match

Body: `{ "username": string, "jobDescription": string }` where the description is 20 to 8000 characters.

`200` with `no-store`: `{ method: "llm" | "rules", score: number, have: string[], adjacent: string[], gap: string[], detail }`. When a Groq key is configured the model extracts requirements and `method` is `llm`; if that fails or yields nothing, the rule-based extractor is used. **The score is always computed by code.**

Status codes: `400` invalid body (message names the field problem), `422` no recognizable skills in the text, `404`, `429`, `502`, `500` as for analyze.

## POST /api/compare

Body: `{ "a": string, "b": string }`. The two usernames must differ (case-insensitive).

`200` with `no-store`: `{ a, b, stats[], strength, languages, skills, roles, differences[] }` as built by `lib/compare.ts`. `differences` are deterministic plain-language sentences. Status codes: `400` (invalid or identical usernames), `404`, `429`, `502`, `500`. Counts as one hit against a 5 per minute limit but runs two analyses.

## GET /api/badge/[username]

Returns `image/svg+xml` reading "DevLens | profile strength N". A trailing `.svg` is accepted. It **always returns HTTP 200**: an invalid username, a rate limit or an upstream error gives a grey "unavailable" badge, so README embeds never show a broken image. Success is cached `public, max-age=300, s-maxage=600, stale-while-revalidate=3600`; failures for 60 s. The response carries its own restrictive CSP.

## GET /api/history/[username]

Query: `limit` (integer 1 to 100, default 30).

`200`: `{ username, points[] ({ createdAt, total, rubricVersion, components }), latest, delta, comparable }`, oldest point first. `delta` is `null` with fewer than two points or when the rubric version changed (`comparable: false`). Public data only. `Cache-Control: public, max-age=60`. Without a database the request is expected to fail with a generic `500` (not tested). Status codes: `400` invalid username, `429`, `500`.

## GET /api/health

`200` with `Cache-Control: no-store`: `{ status: "ok" | "degraded", time, checks: { database: "ok" | "skipped" | "error", llm: "configured" | "not_configured", githubToken: ..., oauth: ... } }`. The database check runs `SELECT 1` with a 2 second timeout and is `skipped` when `DATABASE_URL` is unset. `degraded` means only that the database probe failed; the process still serves, so the HTTP status stays 200. A missing optional key is reported in `checks` but is not degradation. It never calls GitHub or Groq and never returns secrets or error text. `503` only if the handler itself throws. Covered by unit tests; not run against a live deployment.

## Reports (signed in)

Reports are snapshots generated on the server from the username. The client cannot submit report data or a score.

### GET /api/reports

`200`: the 20 most recent reports of the signed-in user, `{ id, githubUsername, atsScore, atsGrade, isPublic, shareToken, rubricVersion, note, createdAt }[]`. (`atsScore` and `atsGrade` are legacy column names; they hold the profile-strength total and label.)

### POST /api/reports

Body (strict, extra keys are rejected): `{ githubUsername: string, isPublic?: boolean (default false), note?: string (max 280) }`. Body larger than 4096 characters returns `413`.

`201`: `{ id, isPublic, shareToken, createdAt }`. `shareToken` is 16 random bytes in base64url and exists only when `isPublic` is true. Status codes: `400`, `401`, `404` unknown GitHub user, `413`, `429`, `502`, `500`.

### GET, PATCH, DELETE /api/reports/[id]

Owner only; anyone else (and malformed ids) gets `404`, so ids cannot be probed.

- `GET` returns the full stored report row.
- `PATCH` body `{ isPublic: boolean }` returns `{ id, isPublic, shareToken }`. Making a report public mints a token if none exists. Making it private keeps the token stored but it stops resolving.
- `DELETE` returns `204`.

### GET /api/reports/public/[token]

No auth. Token must match `^[A-Za-z0-9_-]{16,64}$`. `200`: `{ githubUsername, atsScore, atsGrade, reportData, rubricVersion, createdAt }` with `X-Robots-Tag: noindex`. Private or unknown tokens return the same `404`.

## Custom roles (signed in)

### GET /api/roles

`200`: `{ id, name, requirements[], createdAt }[]` (at most 10).

### POST /api/roles

Body (strict): `{ name: string (1-60), requirements: { skill: string, level: "must" | "nice", years?: int 0-30, raw?: string (max 200) }[] (1-50) }`. `skill` must be an id in `data/skills.json`. Body above 32 KB returns `413`.

`201` with the created role. `400` for an invalid body or unknown skill id, `409` duplicate name for this user, `422` when the user already has 10 roles, `429`.

### DELETE /api/roles

Body: `{ id: string }`. `204` on success, `404` if the role is not found for this user, `400`, `429`.

## Account (signed in)

### GET /api/me

`200` with `no-store`: `{ id, githubUsername, name, image, reportCount, customRoleCount }`.

### DELETE /api/me

Body: `{ "confirm": "DELETE" }` (strict). `204`. Deletes the user; sessions, linked accounts, reports, custom roles and snapshots tied to the account cascade. `400` without the confirmation, `429` after 5 attempts per hour.

## /api/auth/\*

NextAuth with the GitHub provider and database sessions (scope `read:user user:email`). Without `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` no provider is registered and sign-in is unavailable; `/auth/signin` says so. The route file exports only GET and POST. The sign-in page is `/auth/signin` and the error page is `/auth/error`.

## Pages

| Path                          | Notes                                                                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                           | Home. Analyze a username (runs `POST /api/analyze` from the browser)                                                                                           |
| `/u/[username]`               | Shareable page. Server-renders metadata (title with the score) and loads the report client-side. Invalid or unknown users give a real `404`. Dynamic, uncached |
| `/r/[token]`                  | A public saved report. `noindex, nofollow`. Bad, private or unknown tokens give a real `404`                                                                   |
| `/compare`                    | Two-profile comparison; calls `POST /api/compare`                                                                                                              |
| `/account`                    | Signed-in account panel: reports, roles, delete account. `noindex`                                                                                             |
| `/privacy`                    | Typed policy from `lib/privacy.ts` (collected, not collected, third parties, retention, deletion)                                                              |
| `/auth/signin`, `/auth/error` | Sign-in and error pages, `noindex`                                                                                                                             |

OG image routes exist for `/`, `/u/[username]` and `/r/[token]`. They have not been verified locally (see [limitations.md](limitations.md)). `robots.txt` disallows `/api/`, `/auth/`, `/account` and `/r/`.
