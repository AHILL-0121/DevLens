# Limitations

An honest list. Where a number is given it was measured, and the sample size is stated. Where something was never run, it says so.

## What the score cannot see

- **Private work.** Private repositories, private contributions and anything on another host (GitLab, Bitbucket, internal tools) are invisible. A developer who works mostly in private will score low. Treat the score as a lower bound.
- **Employment and role.** Job titles, employers, years of professional experience and team size are not inputs. Do not infer them from the score.
- **Code quality.** The rubric checks repository hygiene (description, topics, license, size, and when scanned, README, tests and CI). It does not read the code, judge design, or run tests. A repository can have all the hygiene markers and be poor.
- **Skill.** Profile strength measures public GitHub signals. It is not a skill assessment and not an applicant-tracking-system score. Stars, forks and followers reward visibility and can be gamed or inherited.
- **Contribution type.** Contribution totals come from GitHub's counts and do not distinguish documentation, generated or trivial commits from substantive ones.
- **Non-GitHub profile work.** Open-source contributions made as pull requests to other people's repositories show only as counts (with a token); the code is not analyzed.

## Seniority heuristic

- The seniority range is a weighted composite of depth, sustained span, breadth, collaboration (with a token), maintainership, recognition (stars and forks) and account age (`lib/seniority.ts`, weights in [scoring-rubric.md](scoring-rubric.md)). Several of these are weak proxies.
- Its first version leaned heavily on stars and forks (one heavily forked tutorial repository drove a profile's range). It was recalibrated to damp popularity, count only repositories with sustained work and halve the span credit for dormant accounts. **The new weights are still a judgement call, checked only against a handful of public profiles, not against real outcomes.**
- The range deliberately widens when data is missing and confidence is capped at `medium`. Show it as a hedge, never as a rank.

## Unauthenticated GitHub

- GitHub allows 60 requests per hour per server IP without a token. One analysis can use many requests: one for the user, one per 100 repos, one for language bytes per analyzable repo, and several for file and manifest scans of the eight most recent repos. A single busy account can use most of the hourly budget, and everyone behind the same server IP shares it.
- When the budget runs out, language data falls back to each repo's primary language (the response says so in `notes`) and the request can fail with 429.
- Without `GITHUB_TOKEN`, commits, pull requests, reviews and the contribution calendar are not fetched. Those score signals show as "not measured" and the score is flagged as a lower bound.
- At most 300 repositories (most recently pushed) are fetched. README/tests/CI and dependency manifests are inspected only for the eight most recently pushed analyzable repos, so hygiene for older repos is scored without those three checks.

## LLM text

- **The raw model is not reliable.** In one small live run on `gpt-oss-120b`, 10 of 15 claims (66.7%) were grounded in the cited facts before verification. That is a sample of 15 claims, not a benchmark.
- **The verifier closes gaps but has its own.** It checks numbers, proper names, technology terms, job-title claims, superlatives and action verbs against the cited facts. It is deterministic and regex-based, so a paraphrase that is wrong in a way no rule covers can pass. It cannot judge whether a true fact is _meaningful_.
- **Hostile text in facts can be quoted back.** Repo descriptions are sanitized and fact text is built from names, counts and taxonomy names, but the live model path was exercised only with synthetic injection inputs, not red-teamed.
- **LLM-as-judge is a tiny sample.** The judge model (`gpt-oss-20b`) scored 5/5 on 2 samples. That says nothing about general quality.
- **Fallbacks.** With no key, a timeout, invalid output or a Groq 429 (the free tier returns them under load), the app shows template text. When some model bullets survive verification but fewer than three, verified template bullets top them up and each line is labelled by source. When none survive, everything is template text. An intermittent Groq HTTP 400 was seen once on the insights call; its cause is unknown and error detail is now logged.
- **Cost and quota.** An analysis that misses the caches makes one LLM call (a job-description match makes another). The only per-user control is the per-IP request limit, not an LLM-specific quota; real traffic needs a paid Groq tier or per-IP LLM limits.

## Test data and evaluation

- **Synthetic fixtures.** 11 of the 15 evaluation profiles are hand-written to look like GitHub API responses. Their expected labels were written by hand (not copied from analyzer output), but a fixture that the same team wrote and then tuned the engine against is not independent evidence. Precision 0.959 and recall 0.975 are for those fixtures only.
- **Real profiles are few and shallow.** 4 real accounts (octocat, torvalds, gaearon, sindresorhus) were recorded without a token, so they have primary-language data only, no language bytes and no file scans. Labels were also hand-written. Real macro precision 1.000 and recall 0.917 come from four accounts and should be read as a smoke check.
- **The committed baseline predates the last accuracy fix.** `evals/results/baseline.json` holds real recall 0.792 and F1 0.867; the current code measures 0.917 and 0.950. The regression guard (F1 drop above 0.03) is therefore looser than it should be until the baseline is regenerated.
- **Dependency-manifest parsing and infrastructure-file detection** are covered by unit tests but were not exercised against the live API.

## Caches and state

- The analysis cache (1 hour, 200 entries) and the LLM cache (24 hours, 500 entries) live in server memory. On serverless they are per instance and reset on cold starts, so two requests can run two analyses and two LLM calls.
- The default rate limiter is also in memory and per instance. `RATE_LIMIT_STORE=postgres` shares it across instances, but the limiter **fails open** when its database errors, so it is abuse mitigation, not a guarantee.
- IP detection trusts `x-forwarded-for`. Behind a proxy that does not overwrite it, a client can spoof its way around the limit.

## Security posture

- The Content-Security-Policy keeps `script-src 'unsafe-inline'` because Next 14 injects inline bootstrap scripts and a nonce-based policy needs middleware and forces dynamic rendering. This weakens the protection CSP gives against XSS.
- Production dependencies have known vulnerabilities (13 at the last `npm audit --omit=dev`: 3 critical, 7 high, 3 moderate), including Next 14 itself. See [upgrade-plan.md](upgrade-plan.md). Reachability of each advisory has not been assessed.
- No error-monitoring service is configured. See [monitoring.md](monitoring.md).

## Things never exercised

These are written and, where possible, unit tested, but were **never run end to end**:

- **A real GitHub OAuth round trip** (no OAuth app credentials were available). Mapping the login to `githubUsername` and the `signIn` event are untested. All signed-in behavior was verified with a user and session seeded directly in the database.
- **The authenticated GitHub path.** The GraphQL contributions query and everything downstream of it (activity score signals, collaboration signals, seniority's collaboration signal) have never run against GitHub because no `GITHUB_TOKEN` was available.
- **A Vercel deployment**, including `prisma migrate deploy` in the build command and the bundled `prompts/` files.
- **GitHub Actions workflows** (CI, e2e, nightly LLM eval) and Dependabot. The YAML validates; nothing has executed.
- **OG images** (`/`, `/u/[username]`, `/r/[token]`). A `@vercel/og` file-path bug on Windows stops them from rendering locally. They are expected to work on Vercel or Linux but that is unconfirmed.
- **Motion-on visual behavior.** Animations were checked in reduced-motion renders only.
- **A real 375 px device.** Only an emulated width was checked.
- **The print stylesheet** was written but not visually checked. The PDF download is covered by a Playwright test with the API mocked and was not clicked through by hand.
- **The signed-in UI** for saving reports and custom roles. The API routes were tested; the browser path was not.
- **The score trend chart** with real history (it needs at least two snapshots over time).
- **Pre-commit hook**: written, not enabled in this repo.

## Not built

- Weekly email digest.
- Streaming for long LLM generations.
- Using the signed-in user's own OAuth token for a larger GitHub quota.
- Neon `main`/`preview` branches and a Vercel preview deploy (manual steps, not done).
