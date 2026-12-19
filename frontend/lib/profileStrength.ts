/**
 * Profile strength, rubric v1 (replaces the invalid "ATS score").
 *
 *   Consistency 25 / Repo quality 30 / Collaboration 20 / Impact 15 / Presentation 10
 *
 * Properties (tested):
 *  - Only *analyzable* repos count (non-fork, non-archived, non-template, non-empty), so adding
 *    empty repos or forks can never raise the score.
 *  - Repo quality uses the mean of the best 5 repos, padded with zeros, so adding another repo
 *    can never lower it, and a pile of weak repos can't inflate it.
 *  - Every signal that cannot be observed (no token, files not scanned) scores 0 and is listed
 *    in `unavailable`; the score is then a lower bound (see `coverage`).
 *  - Pure + deterministic given `now`.
 */
import type {
  ContributionStats,
  GitHubRepo,
  GitHubUser,
  ProfileStrength,
  StrengthComponent,
  StrengthSignal,
} from "@/types/profile";
import { isAnalyzable } from "@/lib/github";

export const RUBRIC_VERSION = "1";

const DAY = 24 * 3600 * 1000;

export interface StrengthInput {
  user: GitHubUser;
  repos: GitHubRepo[];
  contributions?: ContributionStats | null;
  now?: Date;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

function sig(
  id: string,
  label: string,
  max: number,
  frac: number,
  explanation: string,
  available = true,
): StrengthSignal {
  return {
    id,
    label,
    max,
    points: available ? r1(max * clamp01(frac)) : 0,
    available,
    explanation: available
      ? explanation
      : `${explanation} (not measurable with the data available; scored 0)`,
  };
}

function lastPush(r: GitHubRepo): number {
  const t = Date.parse(r.pushed_at ?? r.updated_at);
  return Number.isFinite(t) ? t : 0;
}

const TEST_RE =
  /^(tests?|__tests__|spec|specs|e2e|cypress)\/?$|(^|\/)(jest|vitest|pytest|playwright|cypress)\.config|^pytest\.ini$|^tox\.ini$/i;

/** 0..1 quality of a single repo from the signals we can see. */
export function repoQualityScore(repo: GitHubRepo): { score: number; observed: string[] } {
  const parts: Array<{ w: number; ok: boolean; name: string; available: boolean }> = [];
  parts.push({
    w: 0.15,
    ok: Boolean(repo.description && repo.description.trim().length >= 15),
    name: "description",
    available: true,
  });
  parts.push({ w: 0.1, ok: (repo.topics?.length ?? 0) > 0, name: "topics", available: true });
  parts.push({
    w: 0.15,
    ok: Boolean(repo.license && (repo.license.spdx_id || repo.license.key || repo.license.name)),
    name: "license",
    available: true,
  });
  parts.push({ w: 0.1, ok: repo.size >= 50, name: "substance (>=50 KB)", available: true });
  parts.push({ w: 0.05, ok: Boolean(repo.homepage), name: "homepage/demo", available: true });
  const files = repo.root_files;
  const known = Array.isArray(files);
  const has = (re: RegExp) => (files ?? []).some((f) => re.test(f));
  parts.push({ w: 0.2, ok: known && has(/^readme(\.|$)/i), name: "README", available: known });
  parts.push({
    w: 0.15,
    ok: known && (files ?? []).some((f) => TEST_RE.test(f)),
    name: "tests",
    available: known,
  });
  parts.push({
    w: 0.1,
    ok:
      known && has(/^\.github\/workflows\/|^\.travis\.yml$|^\.circleci\/|^jenkinsfile$|^\.gitlab-ci\.yml$/i),
    name: "CI",
    available: known,
  });
  const avail = parts.filter((p) => p.available);
  const wsum = avail.reduce((a, p) => a + p.w, 0);
  const earned = avail.filter((p) => p.ok).reduce((a, p) => a + p.w, 0);
  return { score: wsum ? earned / wsum : 0, observed: avail.filter((p) => p.ok).map((p) => p.name) };
}

export function calculateProfileStrength(input: StrengthInput): ProfileStrength {
  const now = input.now ?? new Date();
  const { user, contributions } = input;
  const repos = input.repos.filter(isAnalyzable);
  const nowMs = now.getTime();

  // ---------------- Consistency (25)
  const newest = repos.reduce((m, r) => Math.max(m, lastPush(r)), 0);
  const ageDays = newest ? (nowMs - newest) / DAY : Infinity;
  const recencyFrac =
    ageDays <= 30 ? 1 : ageDays <= 90 ? 0.75 : ageDays <= 180 ? 0.5 : ageDays <= 365 ? 0.25 : 0;
  const recent12 = repos.filter((r) => nowMs - lastPush(r) <= 365 * DAY).length;
  const earliest = repos.reduce((m, r) => {
    const t = Date.parse(r.created_at);
    return Number.isFinite(t) ? Math.min(m, t) : m;
  }, Infinity);
  const spanYears = earliest !== Infinity && newest ? Math.max(0, (newest - earliest) / (365.25 * DAY)) : 0;
  const consistency: StrengthSignal[] = [
    contributions
      ? sig(
          "activeDays",
          "Active days (12 mo)",
          10,
          contributions.activeDays / 150,
          `${contributions.activeDays} days with contributions in the last 12 months (full marks at 150).`,
        )
      : sig(
          "activeDays",
          "Active days (12 mo)",
          10,
          0,
          "Active contribution days need a GitHub token",
          false,
        ),
    sig(
      "recency",
      "Latest push",
      6,
      recencyFrac,
      Number.isFinite(ageDays)
        ? `Most recent push was ${Math.round(ageDays)} days ago.`
        : "No pushes found in analyzable repos.",
    ),
    sig(
      "recentRepos",
      "Repos touched in 12 mo",
      4,
      recent12 / 4,
      `${recent12} repos pushed in the last 12 months (full marks at 4).`,
    ),
    sig(
      "longevity",
      "Sustained span",
      5,
      spanYears / 3,
      `Work spans about ${r1(spanYears)} years (full marks at 3).`,
    ),
  ];

  // ---------------- Repo quality (30)
  const scored = repos
    .map((r) => ({ r, q: repoQualityScore(r) }))
    .sort((a, b) => b.q.score - a.q.score || a.r.name.localeCompare(b.r.name));
  const top5 = scored.slice(0, 5);
  const meanTop = top5.reduce((a, s) => a + s.q.score, 0) / 5;
  const filesScanned = repos.filter((r) => Array.isArray(r.root_files)).length;
  const withLicense = repos.filter((r) => r.license).length;
  const repoQuality: StrengthSignal[] = [
    sig(
      "topRepoHygiene",
      "Hygiene of best 5 repos",
      27,
      meanTop,
      `Average hygiene (description, topics, license, size${filesScanned ? ", README, tests, CI" : ""}) of your best 5 repos is ${Math.round(meanTop * 100)}%; fewer than 5 repos counts as 0 for the missing slots.`,
    ),
    sig(
      "fileChecks",
      "README / tests / CI inspected (informational)",
      0,
      0,
      filesScanned
        ? `Root files were inspected for ${filesScanned} repos.`
        : "README/tests/CI presence not inspected",
      filesScanned > 0,
    ),
    sig(
      "licensed",
      "Licensed repos",
      3,
      Math.min(withLicense, 3) / 3,
      `${withLicense} analyzable repos declare a license (full marks at 3).`,
    ),
  ];

  // ---------------- Collaboration (20)
  const externalForks = repos.reduce((a, r) => a + (r.forks_count || 0), 0);
  const engaged = repos.filter((r) => (r.forks_count || 0) > 0 || (r.open_issues_count || 0) > 0).length;
  const collaboration: StrengthSignal[] = [
    contributions
      ? sig(
          "pullRequests",
          "Pull requests (12 mo)",
          8,
          contributions.totalPullRequests / 30,
          `${contributions.totalPullRequests} pull requests opened in 12 months (full marks at 30).`,
        )
      : sig(
          "pullRequests",
          "Pull requests (12 mo)",
          8,
          0,
          "Pull request activity needs a GitHub token",
          false,
        ),
    contributions
      ? sig(
          "reviews",
          "Code reviews (12 mo)",
          6,
          contributions.totalReviews / 20,
          `${contributions.totalReviews} pull request reviews in 12 months (full marks at 20).`,
        )
      : sig("reviews", "Code reviews (12 mo)", 6, 0, "Review activity needs a GitHub token", false),
    sig(
      "externalForks",
      "Others forking your work",
      3,
      Math.log10(1 + externalForks) / 1.3,
      `${externalForks} forks of your repos by other people (full marks at about 20).`,
    ),
    sig(
      "engagedRepos",
      "Repos with outside engagement",
      3,
      engaged / 3,
      `${engaged} repos have forks or open issues from others (full marks at 3).`,
    ),
  ];

  // ---------------- Impact (15)
  const stars = repos.reduce((a, r) => a + (r.stargazers_count || 0), 0);
  const impact: StrengthSignal[] = [
    sig(
      "stars",
      "Stars on original work",
      8,
      Math.log10(1 + stars) / 2.5,
      `${stars} stars across original, non-archived repos (full marks at about 300).`,
    ),
    sig(
      "followers",
      "Followers",
      4,
      Math.log10(1 + (user.followers || 0)) / 2.5,
      `${user.followers || 0} followers (full marks at about 300).`,
    ),
    sig(
      "forkImpact",
      "Forks of your repos",
      3,
      Math.log10(1 + externalForks) / 1.7,
      `${externalForks} total forks (full marks at about 50).`,
    ),
  ];

  // ---------------- Presentation (10)
  const bio = (user.bio ?? "").trim();
  const hasProfileReadme = repos.some((r) => r.name.toLowerCase() === user.login.toLowerCase());
  const presentation: StrengthSignal[] = [
    sig(
      "name",
      "Display name",
      1.5,
      user.name && user.name.trim() ? 1 : 0,
      user.name ? "Profile has a display name." : "No display name set.",
    ),
    sig(
      "bio",
      "Bio",
      3,
      bio.length >= 20 ? 1 : bio.length > 0 ? 0.5 : 0,
      bio ? `Bio is ${bio.length} characters.` : "No bio set.",
    ),
    sig(
      "links",
      "Link or location",
      2,
      (user.blog && user.blog.trim() ? 0.6 : 0) + (user.location ? 0.4 : 0),
      `Website: ${user.blog ? "yes" : "no"}, location: ${user.location ? "yes" : "no"}.`,
    ),
    sig(
      "profileReadme",
      "Profile README repo",
      3.5,
      hasProfileReadme ? 1 : 0,
      hasProfileReadme
        ? `Found ${user.login}/${user.login} profile repository.`
        : `No ${user.login}/${user.login} profile README repository.`,
    ),
  ];

  const mk = (
    id: StrengthComponent["id"],
    name: string,
    max: number,
    signals: StrengthSignal[],
  ): StrengthComponent => {
    const sum = signals.reduce((a, s) => a + s.points, 0);
    return { id, name, max, points: r1(Math.min(max, sum)), signals };
  };
  const components = [
    mk("consistency", "Consistency", 25, consistency),
    mk("repoQuality", "Repo quality", 30, repoQuality),
    mk("collaboration", "Collaboration", 20, collaboration),
    mk("impact", "Impact", 15, impact),
    mk("presentation", "Presentation", 10, presentation),
  ];
  const rawTotal = components.reduce(
    (a, c) =>
      a +
      Math.min(
        c.max,
        c.signals.reduce((x, s) => x + s.points, 0),
      ),
    0,
  );
  const total = Math.max(0, Math.min(100, Math.round(rawTotal)));
  const allSignals = components.flatMap((c) => c.signals);
  const observableMax = allSignals.filter((s) => s.available).reduce((a, s) => a + s.max, 0);
  return {
    rubricVersion: RUBRIC_VERSION,
    total,
    label: labelFor(total),
    components,
    explanations: allSignals.map((s) => `${s.label}: ${s.explanation} (${s.points}/${s.max})`),
    unavailable: allSignals.filter((s) => !s.available).map((s) => s.label),
    coverage: +(observableMax / 100).toFixed(2),
  };
}

export function labelFor(total: number): string {
  if (total < 20) return "Just getting started";
  if (total < 40) return "Taking shape";
  if (total < 60) return "Established";
  if (total < 80) return "Strong";
  return "Standout";
}
