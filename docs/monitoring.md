# Monitoring (documentation only)

No error-monitoring or uptime service has been set up; this describes what to configure. Nothing here has been tried against a live deployment.

## Built in

- Vercel runtime logs (Project > Logs) show route errors. The server logs `Analysis error:`, `Match error:` and `Compare error:` with the error message only, plus warnings such as `rate limiter unavailable, allowing request` and `snapshot not recorded`. LLM calls emit metrics (task, model, mode, status, HTTP status, provider error code, latency, token usage) through the `LlmLogger` in `lib/llm.ts`; request content is never logged.
- Vercel Analytics / Speed Insights can be enabled in the dashboard without code changes.

## Health endpoint

`GET /api/health` (see [api.md](api.md)) returns `{ status: "ok" | "degraded", time, checks: { database, llm, githubToken, oauth } }` with `Cache-Control: no-store`. It runs `SELECT 1` only when `DATABASE_URL` is set (2 second timeout), never calls GitHub or Groq, and reports optional configuration (`configured` or `not_configured`) without ever returning a secret or an error message. `status` is `degraded` only when the database probe fails, and the HTTP status is still 200, so an uptime monitor should alert on the **body** (`"status":"degraded"` or `"database":"error"`) as well as on non-200 codes. It is unit tested and has not been run against a deployment.

## Uptime check

1. Create a free monitor (UptimeRobot, Better Stack, or Vercel Checks) for `GET https://YOUR_DOMAIN/` and `GET /api/health` (keyword check on `"status":"ok"`).
2. 5-minute interval, 3 consecutive failures before alerting, notify by email or Slack.
3. Keep a separate daily synthetic check that POSTs `/api/analyze` for a known account, and treat a 429 as "degraded", not "down".

## Error monitoring

Sentry (free tier) with `@sentry/nextjs` is the usual choice. Scrub usernames from breadcrumbs if you adopt a privacy stance that requires it.

## Alert thresholds (starting points)

- Availability below 99% over 24 h.
- 5xx rate above 2% of requests over 15 min.
- `/api/analyze` p95 above 15 s.
- LLM fallback rate (`mode: template` with a `fallbackReason`) above 25% over 1 h.
- GitHub 403/429 responses sustained for 10 min: set or rotate `GITHUB_TOKEN`.
- Groq 429s or `LLM unavailable` fallback reasons above the threshold: check the Groq tier (the free tier returns 429 under load).
- `rate limiter unavailable` warnings: the limiter is failing open; check Neon.
