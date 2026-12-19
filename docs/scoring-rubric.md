# Profile strength rubric v1

Implemented in `frontend/lib/profileStrength.ts` (`RUBRIC_VERSION = "1"`). Total 100, rounded to an integer.

| Component     | Max |
| ------------- | --- |
| Consistency   | 25  |
| Repo quality  | 30  |
| Collaboration | 20  |
| Impact        | 15  |
| Presentation  | 10  |

## Which repos count

Only analyzable repos (`isAnalyzable` in `lib/github.ts`): not forks, not archived, not disabled, not templates, not empty (size above 0). Empty repos and forks cannot raise the score.

## Signals

**Consistency (25)**

- Active contribution days, 12 months: 10 pts, full at 150 days. Needs `GITHUB_TOKEN`.
- Latest push: 6 pts. 1.0 if within 30 days, 0.75 within 90, 0.5 within 180, 0.25 within 365, else 0.
- Repos pushed in last 12 months: 4 pts, full at 4 repos.
- Sustained span (oldest creation to newest push): 5 pts, full at 3 years.

**Repo quality (30)**

- Hygiene of the best 5 repos: 27 pts. Mean of the five best per-repo scores; fewer than 5 repos count 0 for missing slots. Per-repo weights: description (>=15 chars) .15, topics .10, license .15, size >= 50 KB .10, homepage .05, README .20, tests .15, CI .10. README/tests/CI are included only when root files were scanned (the eight most recently pushed repos); otherwise they are excluded and the rest is renormalized. Tests are detected from root names such as `test/`, `tests/`, `__tests__/`, `spec/`, `e2e/`, `cypress/` or a jest/vitest/pytest/playwright/cypress config; CI from `.github/workflows/`, `.travis.yml`, `.circleci/`, `Jenkinsfile` or `.gitlab-ci.yml`.
- Licensed repos: 3 pts, full at 3.

**Collaboration (20)**

- Pull requests, 12 months: 8 pts, full at 30. Needs token.
- Reviews, 12 months: 6 pts, full at 20. Needs token.
- Forks by others: 3 pts, `log10(1+forks)/1.3` (full around 20). The count is the `forks_count` of the account's own analyzable repos.
- Repos with forks or open issues: 3 pts, full at 3 repos.

**Impact (15)**

- Stars on original repos: 8 pts, `log10(1+stars)/2.5` (full around 300).
- Followers: 4 pts, same curve.
- Total forks: 3 pts, `log10(1+forks)/1.7` (full around 50).

**Presentation (10)**

- Display name 1.5, bio 3 (full at 20+ chars, half if shorter), link or location 2 (website earns 60% of it, location 40%), profile README repo 3.5. The profile README check looks for an analyzable (non-empty, non-fork) repository named exactly like the login; it does not read its content.

## Labels

0-19 Just getting started, 20-39 Taking shape, 40-59 Established, 60-79 Strong, 80-100 Standout.

## Missing data

A signal that cannot be observed (no token, files not scanned) scores 0 and is listed in `unavailable`. `coverage` is the observable maximum divided by 100, so a coverage below 1 means the score is a lower bound. The report shows a "Not measured" note.

## Properties covered by tests

Adding forks or empty repos never raises the score; adding another repo never lowers repo quality; the function is deterministic given `now`.

## Seniority range (separate from the score)

Implemented in `frontend/lib/seniority.ts`. It does not feed the profile-strength total. It produces a hedged range such as "Junior-Mid" (or "Insufficient evidence" when there are no analyzable repos) plus reasons, and a confidence that is only ever `low` or `medium`.

Each signal is scaled 0 to 1 and weighted (weights sum to 1.0):

| Signal         | Weight | What it measures                                                                                                                                                   |
| -------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Depth          | 0.20   | Skills at proficiency 3 or higher (full at 4)                                                                                                                      |
| Sustained span | 0.20   | Years from first creation to latest push (full at 6); halved when nothing substantial was pushed in the last 18 months                                             |
| Breadth        | 0.15   | Distinct skill categories with working-level evidence (full at 5)                                                                                                  |
| Collaboration  | 0.15   | Pull requests (per 60) and reviews (per 40) over 12 months. Only when measured (needs a token); otherwise dropped and the range widens                             |
| Maintainership | 0.17   | Original repos with sustained own work (60 or more days between creation and last push, at least 10 KB) pushed in the last 18 months (full at 5)                   |
| Recognition    | 0.08   | Stars and forks on a log scale; repos without sustained work count at 25 percent. Deliberately the smallest popularity weight because stars and forks are gameable |
| Account age    | 0.05   | GitHub account age (full at 8 years)                                                                                                                               |

Unobserved signals are dropped and the rest renormalized. The composite maps to Junior (below 0.30), Mid (below 0.60) or Senior. The range is the level at composite minus `u` through composite plus `u`, where `u = 0.10 + 0.4 x (unobserved weight) + 0.3 x (1 - profile-strength coverage) + thin-evidence penalty` (0.12 for fewer than 3 repos, 0.05 for fewer than 6). Confidence is `low` when `u` is 0.28 or more. The weights are a judgement call and have **not been calibrated against real outcomes**; see [limitations.md](limitations.md).

## What it is not

It measures public GitHub signals. It is not a skill assessment and not an applicant-tracking-system score.
