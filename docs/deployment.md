# Deployment: Vercel + Neon

**Status.** The Neon half was exercised from a local machine: the init migration applied to an empty Neon database (8 tables), an authenticated API flow passed, and the Postgres rate limiter worked. **A Vercel deployment has never been done**, and the GitHub OAuth round trip has never been run. Follow the steps and tick off the smoke tests at the end.

## 1. Neon

1. Create a Neon project (and, if you want isolation, a `preview` branch next to `main`).
2. Copy two connection strings:
   - **Pooled**, host contains `-pooler`. Use it as `DATABASE_URL`. Append `&pgbouncer=true` (and `connect_timeout=15`). This is what the running app uses.
   - **Direct** (the same host without `-pooler`). Use it as `DIRECT_URL`. Prisma uses it for migrations, because migrations need a session that a transaction pooler does not give. The schema declares both (`url = env("DATABASE_URL")`, `directUrl = env("DIRECT_URL")`).
3. Apply the schema from `frontend/`:

   ```bash
   npx prisma migrate deploy
   ```

   `migrate deploy` applies existing migrations only; it never creates or resets anything. Use `migrate dev` only on a throwaway development database.

## 2. GitHub OAuth app (optional)

Sign-in is optional. Without OAuth credentials the app still analyzes profiles; the sign-in page says sign-in is unavailable and signed-in routes return `401`.

To enable it:

1. GitHub, Settings, Developer settings, OAuth Apps, New OAuth App.
2. Homepage URL: your site URL. Authorization callback URL: `https://YOUR_DOMAIN/api/auth/callback/github` (locally `http://localhost:3000/api/auth/callback/github`). An OAuth app has one callback URL, so use a separate app per environment.
3. Generate a client secret. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Both must be present or the provider is not registered.
4. Requested scope: `read:user user:email`.

## 3. `GITHUB_TOKEN` (strongly recommended)

Create a **fine-grained personal access token** with **no extra permissions**; public data needs none. It raises the limit from 60 to 5000 requests per hour and unlocks commits, pull requests, reviews, the contribution calendar and language bytes for every repository. Keep it server-side only. Without it, expect 429s from GitHub quickly on a shared egress IP. Do not give it write scopes.

## 4. Groq key (optional)

Create a key at console.groq.com and set `GROQ_API_KEY`. Without it the app serves template text and labels it as such. The free tier returns HTTP 429 under parallel load; the app then falls back to templates. Decide on a paid tier before real traffic.

## 5. Vercel

1. Import the repository. Set **Root Directory** to `frontend`, framework Next.js.
2. Set the environment variables below for Production (and Preview if you use it).
3. **Build command:** `prisma migrate deploy && next build`. `postinstall` already runs `prisma generate`.
4. Deploy.

### Environment variables

| Variable                                   | Required?                                           | Notes                                                                                                                                                                   |
| ------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                             | Yes for any database feature                        | Neon **pooled** string                                                                                                                                                  |
| `DIRECT_URL`                               | Yes (migrations; declared by the schema)            | Neon **direct** string, non-pooled                                                                                                                                      |
| `NEXTAUTH_SECRET`                          | Yes for sign-in and account routes (16+ characters) | `openssl rand -base64 32`                                                                                                                                               |
| `NEXTAUTH_URL`                             | Recommended                                         | Your production URL. Vercel can infer it on previews                                                                                                                    |
| `NEXT_PUBLIC_SITE_URL`                     | Recommended                                         | Absolute URLs for sitemap, robots and OG images. A comma-separated list is accepted; production picks the first non-localhost https origin. Invalid entries are ignored |
| `RATE_LIMIT_STORE`                         | Set to `postgres` in production                     | Default `memory` is per instance and resets on cold start                                                                                                               |
| `IP_HASH_SECRET`                           | Set in production                                   | 16+ characters. Falls back to `NEXTAUTH_SECRET`; if both are missing a fixed dev secret is used                                                                         |
| `GITHUB_TOKEN`                             | Optional, recommended                               | See section 3                                                                                                                                                           |
| `GROQ_API_KEY`                             | Optional                                            | See section 4                                                                                                                                                           |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Optional                                            | See section 2                                                                                                                                                           |
| `LLM_MODEL`                                | Optional                                            | Default `openai/gpt-oss-120b`                                                                                                                                           |
| `LLM_TIMEOUT_MS`                           | Optional                                            | Default 15000, maximum 60000                                                                                                                                            |
| `LLM_JUDGE_MODEL`                          | Optional, evals only                                | Different model for the live judge eval                                                                                                                                 |

Secrets are never committed. `.env*` files are gitignored. CI uses dummy values only. `GROQ_API_KEY` as a GitHub Actions secret enables the nightly live eval; without it that workflow skips.

## Notes

- `maxDuration = 30` is set on the analyze, match, compare, badge and reports routes; your Vercel plan must allow it.
- Prompts are read from `prompts/*.md` at runtime. `next.config.js` includes them for `/api/**` through `outputFileTracingIncludes`; confirm on the first deploy that, with a Groq key set, reports are not stuck in template mode with `fallbackReason` "LLM unavailable (error)" (what a missing prompt file would produce).
- Memory caches (analysis 1 h, LLM 24 h) reset per cold start.
- Retention: `cleanupSnapshots` in `lib/history.ts` deletes snapshots older than 12 months but nothing calls it yet. Schedule it (for example a Vercel cron route) or the `/privacy` retention statement will not be true. Rate-limit buckets are cleaned up opportunistically.
- OG images are expected to work on Vercel; they failed locally on Windows because of an `@vercel/og` path bug and have not been verified anywhere.
- `GET /api/health` reports database reachability and which optional keys are configured; see [monitoring.md](monitoring.md).

## Post-deploy smoke test

Run these against the deployed URL and write down the result of each.

1. `GET /` returns 200 and renders; one `h1`. `GET /api/health` returns `"status":"ok"` and `"database":"ok"` (and `configured` for the keys you set).
2. Analyze a public user from the home page. Expect a report within about 10 seconds and no 5xx.
3. `GET /u/octocat` returns 200; `GET /u/not--a-user` returns a real 404.
4. `GET /api/badge/octocat` returns an SVG with status 200.
5. `POST /api/compare` with two usernames returns 200.
6. `POST /api/match` with a pasted job description returns a score.
7. Hit `POST /api/analyze` 11 times within a minute from one IP: the 11th returns 429 with `Retry-After`. With `RATE_LIMIT_STORE=postgres`, check the `RateLimitBucket` table gained rows whose `key` is a 64-character hash, not an IP.
8. `GET /api/history/octocat` returns points after analyses have run (needs `DATABASE_URL`).
9. Report text shows its mode: `mode: "llm"` with a model name when `GROQ_API_KEY` is set, otherwise `template` with a reason.
10. If OAuth is configured: sign in with GitHub, land on `/account`, save a report, toggle it public, open `/r/[token]` in a private window (200, `noindex`), set it private and confirm the same URL is now 404, then delete the account and confirm the rows are gone.
11. `GET /r/invalidtoken0000000` returns 404, not 200.
12. Open the OG image URLs (`/opengraph-image`, `/u/octocat/opengraph-image`) and confirm they render.
13. Response headers on `/` include a `Content-Security-Policy`, `Strict-Transport-Security` and `X-Frame-Options: DENY`.
14. Check Vercel logs for `rate limiter unavailable`, `snapshot not recorded` and LLM error codes.
