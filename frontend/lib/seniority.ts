/**
 * Seniority estimate: a hedged RANGE derived from public GitHub evidence, never a verdict.
 *
 * Signals (each 0..1, weights sum to 1.0). Stars and forks are gameable (one forked-template repo such
 * as Spoon-Knife carries thousands of forks), so popularity gets the smallest weight and is damped:
 *   depth            0.20  skills at proficiency >= 3 (saturates at 4)
 *   sustained span   0.20  (halved when nothing was pushed in the last 18 months) years from first to latest push across original repos that show sustained work (saturates at 6)
 *   breadth          0.15  distinct skill categories with working-level evidence (saturates at 5)
 *   collaboration    0.15  PRs + reviews in the last 12 months (only when measured; needs a token)
 *   maintainership   0.17  number of original repos that show sustained own work (>= 60 days between
 *                          creation and last push, and >= 10 KB so hello-world style repos do not count) and were pushed in the last 18 months (saturates at 5)
 *   recognition      0.08  stars/forks, log-scaled. Repos without sustained work count at 25 % (a repo that
 *                          was created and never touched again is not evidence of seniority); forks weigh 20 %
 *   account age      0.05  GitHub account age (saturates at 8 years)
 * Signals that cannot be observed are dropped and renormalised, and widen the range. The range half-width is
 *   u = 0.10 + 0.4 * (unobserved weight) + 0.3 * (1 - profile-strength coverage) + thin-evidence penalty (< 3 repos 0.12, < 6 repos 0.05)
 * so low coverage always widens the range. Levels: composite < 0.30 Junior, < 0.60 Mid, else Senior.
 * Pure and deterministic given `now`.
 */
import type { ContributionStats, GitHubRepo, GitHubUser, SkillModel } from "@/types/profile";
import { isAnalyzable } from "@/lib/github";
import { getTaxonomySkill, heldSkills } from "@/lib/skillModel";

export type SeniorityLevel = "Junior" | "Mid" | "Senior";
export const LEVELS: SeniorityLevel[] = ["Junior", "Mid", "Senior"];

export interface Seniority {
  /** e.g. "Junior–Mid", "Mid", or "Insufficient evidence" */
  range: string;
  low: SeniorityLevel | null;
  high: SeniorityLevel | null;
  reasons: string[];
  confidence: "low" | "medium" | "high";
  /** 0..1 composite of the observed signals (exposed for tests/debugging) */
  composite: number;
}

export interface SeniorityInput {
  user: GitHubUser;
  repos: GitHubRepo[];
  skillModel: SkillModel;
  contributions?: ContributionStats | null;
  /** 0..1 profile-strength coverage (share of the rubric that was observable) */
  coverage?: number;
  now?: Date;
}

const DAY = 24 * 3600 * 1000;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

interface Signal {
  id: string;
  weight: number;
  value: number;
  available: boolean;
  reason: string;
}

function levelAt(x: number): SeniorityLevel {
  return x < 0.3 ? "Junior" : x < 0.6 ? "Mid" : "Senior";
}

export function estimateSeniority(input: SeniorityInput): Seniority {
  const now = (input.now ?? new Date()).getTime();
  const repos = input.repos.filter(isAnalyzable);
  const held = heldSkills(input.skillModel, 2);
  if (repos.length === 0) {
    return {
      range: "Insufficient evidence",
      low: null,
      high: null,
      reasons: ["No original, non-empty repositories were available to analyze."],
      confidence: "low",
      composite: 0,
    };
  }

  const categories = new Set(
    held.map((s) => getTaxonomySkill(s.id)?.category).filter((c): c is string => !!c && c !== "concept"),
  );
  const deep = held.filter((s) => s.proficiency >= 3).length;
  const created = Date.parse(input.user.created_at);
  const ageYears = Number.isFinite(created) ? Math.max(0, (now - created) / (365.25 * DAY)) : 0;
  const stars = repos.reduce((a, r) => a + (r.stargazers_count || 0), 0);
  const forks = repos.reduce((a, r) => a + (r.forks_count || 0), 0);
  const sustainedWork = (r: GitHubRepo) => {
    const created = Date.parse(r.created_at);
    const pushed = Date.parse(r.pushed_at ?? r.updated_at);
    return (
      Number.isFinite(created) && Number.isFinite(pushed) && pushed - created >= 60 * DAY && r.size >= 10
    );
  };
  // span of years covered by repos that show sustained work (dormant create-and-forget repos do not count)
  const worked = repos.filter(sustainedWork);
  const times = worked.map((r) => Date.parse(r.created_at)).filter(Number.isFinite);
  const pushes = worked.map((r) => Date.parse(r.pushed_at ?? r.updated_at)).filter(Number.isFinite);
  const spanYears =
    times.length && pushes.length
      ? Math.max(0, (Math.max(...pushes) - Math.min(...times)) / (365.25 * DAY))
      : 0;
  const maintained = repos.filter((r) => {
    const pushed = Date.parse(r.pushed_at ?? r.updated_at);
    return sustainedWork(r) && Number.isFinite(pushed) && now - pushed <= 548 * DAY;
  }).length;
  // damped popularity: only repos with sustained work count in full
  const damp = (r: GitHubRepo) => (sustainedWork(r) ? 1 : 0.25);
  const effStars = repos.reduce((a, r) => a + (r.stargazers_count || 0) * damp(r), 0);
  const effForks = repos.reduce((a, r) => a + (r.forks_count || 0) * damp(r), 0);
  const topStars = repos.reduce((m, r) => Math.max(m, (r.stargazers_count || 0) * damp(r)), 0);
  const recognition = clamp01(
    (Math.log10(1 + topStars) / 3.5) * 0.5 +
      (Math.log10(1 + effStars) / 4) * 0.3 +
      (Math.log10(1 + effForks) / 4) * 0.2,
  );
  const c = input.contributions;

  const signals: Signal[] = [
    {
      id: "breadth",
      weight: 0.15,
      value: clamp01(categories.size / 5),
      available: true,
      reason: held.length
        ? `${held.length} skill${held.length === 1 ? "" : "s"} with working-level evidence across ${categories.size} categor${categories.size === 1 ? "y" : "ies"}`
        : "No skill has reached working-level proficiency yet (familiar-level only)",
    },
    {
      id: "depth",
      weight: 0.2,
      value: clamp01(deep / 4),
      available: true,
      reason: deep
        ? `${deep} skill${deep === 1 ? "" : "s"} at proficiency 3 or higher`
        : "No skills at proficiency 3 or higher yet",
    },
    {
      id: "age",
      weight: 0.05,
      value: clamp01(ageYears / 8),
      available: true,
      reason: `GitHub account is about ${ageYears.toFixed(1)} years old`,
    },
    {
      id: "sustained",
      weight: 0.2,
      value: clamp01(spanYears / 6) * (maintained > 0 ? 1 : 0.5),
      available: true,
      reason:
        maintained > 0
          ? `work spans about ${spanYears.toFixed(1)} years`
          : `work spans about ${spanYears.toFixed(1)} years, but nothing substantial was pushed in the last 18 months (credit halved)`,
    },
    c
      ? {
          id: "collaboration",
          weight: 0.15,
          value: clamp01((c.totalPullRequests / 60 + c.totalReviews / 40) / 2),
          available: true,
          reason: `${c.totalPullRequests} pull requests and ${c.totalReviews} reviews in the last 12 months`,
        }
      : {
          id: "collaboration",
          weight: 0.15,
          value: 0,
          available: false,
          reason: "pull request and review activity was not measured (needs a GitHub token)",
        },
    {
      id: "maintainership",
      weight: 0.17,
      value: clamp01(maintained / 5),
      available: true,
      reason: `${maintained} original repositor${maintained === 1 ? "y" : "ies"} with sustained work (60+ days of history) pushed in the last 18 months`,
    },
    {
      id: "recognition",
      weight: 0.08,
      value: recognition,
      available: true,
      reason: `${stars} stars and ${forks} forks on original repositories (counted at reduced weight; popularity is easy to inflate)`,
    },
  ];

  const avail = signals.filter((s) => s.available);
  const wsum = avail.reduce((a, s) => a + s.weight, 0);
  const composite = avail.reduce((a, s) => a + s.weight * s.value, 0) / wsum;

  // uncertainty: unobserved signals, low overall coverage, and thin evidence all widen the range
  const unobserved = 1 - wsum;
  const cov = input.coverage ?? 1;
  const thin = repos.length < 3 ? 0.12 : repos.length < 6 ? 0.05 : 0;
  const u = 0.1 + unobserved * 0.4 + (1 - cov) * 0.3 + thin;
  const lo = levelAt(composite - u);
  const hi = levelAt(composite + u);
  const range = lo === hi ? lo : `${lo}–${hi}`;
  // public GitHub data alone never justifies "high" confidence in a seniority estimate
  const confidence: Seniority["confidence"] = u >= 0.28 ? "low" : "medium";

  const reasons = [
    ...avail.sort((a, b) => b.weight * b.value - a.weight * a.value).map((s) => s.reason),
    ...signals.filter((s) => !s.available).map((s) => s.reason),
    "This is a hedged estimate from public GitHub evidence, not a verdict; private work and employment history are invisible.",
  ];
  return { range, low: lo, high: hi, reasons, confidence, composite: +composite.toFixed(3) };
}
