import type {
  ContributionStats,
  GitHubData,
  GitHubRepo,
  GitHubUser,
  ProfileAnalysis,
  ProfileStrength,
  RepoPartition,
  RoleAnalysis,
  SkillModel,
} from "@/types/profile";
import { isAnalyzable } from "@/lib/github";
import { buildSkillModel, heldSkills } from "@/lib/skillModel";
import { matchRoles } from "@/lib/roleMatcher";
import { calculateProfileStrength } from "@/lib/profileStrength";

const MS_PER_MONTH = 30.44 * 24 * 3600 * 1000;

/** Split repos into analyzable vs excluded buckets (does not mutate the input). */
export function partitionRepos(repos: GitHubRepo[]): RepoPartition {
  const p: RepoPartition = { analyzed: [], forks: [], archived: [], empty: [], templates: [] };
  for (const r of repos) {
    if (r.fork) p.forks.push(r);
    else if (r.archived || r.disabled) p.archived.push(r);
    else if (r.is_template) p.templates.push(r);
    else if (r.size <= 0) p.empty.push(r);
    else p.analyzed.push(r);
  }
  return p;
}

/** Integer percentages that always sum to exactly 100 (largest remainder). */
export function toPercentages(values: Record<string, number>): Record<string, number> {
  const entries = Object.entries(values).filter(([, v]) => v > 0);
  const total = entries.reduce((a, [, v]) => a + v, 0);
  if (!total) return {};
  const raw = entries.map(([k, v]) => ({ k, exact: (v / total) * 100 }));
  const floors = raw.map((r) => ({ ...r, base: Math.floor(r.exact), rem: r.exact - Math.floor(r.exact) }));
  let left = 100 - floors.reduce((a, r) => a + r.base, 0);
  [...floors]
    .sort((a, b) => b.rem - a.rem || a.k.localeCompare(b.k))
    .forEach((r) => {
      if (left > 0) {
        r.base++;
        left--;
      }
    });
  const out: Record<string, number> = {};
  floors.forEach((r) => {
    if (r.base > 0) out[r.k] = r.base;
  });
  return out;
}

export interface AnalyzeOptions {
  now?: Date;
  /** counts for display when repos were already filtered by the caller */
  contributions?: ContributionStats | null;
  truncated?: boolean;
  notes?: string[];
}

/**
 * Aggregate stats over the analyzable subset of `repos` (forks/archived/empty/templates are
 * excluded but counted). Never mutates `repos`.
 */
export function analyzeRepos(repos: GitHubRepo[], opts: AnalyzeOptions = {}): ProfileAnalysis {
  const now = (opts.now ?? new Date()).getTime();
  const part = partitionRepos(repos);
  const own = part.analyzed;

  const bytes: Record<string, number> = {};
  const primaryCounts: Record<string, number> = {};
  let haveBytes = false;
  for (const r of own) {
    if (r.languages && Object.keys(r.languages).length) {
      haveBytes = true;
      for (const [l, b] of Object.entries(r.languages)) bytes[l] = (bytes[l] ?? 0) + b;
    }
    if (r.language) primaryCounts[r.language] = (primaryCounts[r.language] ?? 0) + 1;
  }
  const basis = haveBytes ? bytes : primaryCounts;
  const languageDistribution = toPercentages(basis);
  const topLanguages = Object.entries(basis)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([l]) => l);

  const totalStars = own.reduce((a, r) => a + (r.stargazers_count || 0), 0);
  const recentActivity = own.filter(
    (r) => now - Date.parse(r.pushed_at ?? r.updated_at) <= 6 * MS_PER_MONTH,
  ).length;

  const model = buildSkillModel(own, { now: new Date(now) });
  const techStack = heldSkills(model)
    .map((s) => s.name)
    .sort((a, b) => a.localeCompare(b));

  const topRepos = [...own]
    .sort((a, b) => b.stargazers_count - a.stargazers_count || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map((r) => ({
      name: r.name,
      description: r.description,
      stars: r.stargazers_count,
      language: r.language,
      url: r.html_url,
    }));

  return {
    totalRepos: own.length,
    totalStars,
    topLanguages,
    languageDistribution,
    averageStars: own.length ? Math.round(totalStars / own.length) : 0,
    recentActivity,
    techStack,
    topRepos,
    forksCount: part.forks.length,
    archivedCount: part.archived.length,
    emptyCount: part.empty.length,
    templateCount: part.templates.length,
    fetchedRepos: repos.length,
    truncated: opts.truncated ?? false,
    languageBytes: haveBytes ? bytes : undefined,
    bytesBased: haveBytes,
    contributions: opts.contributions ?? null,
    dataNotes: opts.notes ?? [],
  };
}

export interface FullAnalysis {
  analysis: ProfileAnalysis;
  skillModel: SkillModel;
  roles: RoleAnalysis;
  strength: ProfileStrength;
  analyzedRepos: GitHubRepo[];
}

/** Whole deterministic pipeline from fetched data. Pure given `now`. */
export function analyzeProfile(
  data:
    | GitHubData
    | {
        user: GitHubUser;
        repos: GitHubRepo[];
        truncated?: boolean;
        contributions?: ContributionStats | null;
        notes?: string[];
      },
  now: Date = new Date(),
): FullAnalysis {
  const analysis = analyzeRepos(data.repos, {
    now,
    contributions: data.contributions ?? null,
    truncated: data.truncated ?? false,
    notes: data.notes ?? [],
  });
  const analyzedRepos = data.repos.filter(isAnalyzable);
  const skillModel = buildSkillModel(analyzedRepos, { now });
  const roles = matchRoles(skillModel);
  const strength = calculateProfileStrength({
    user: data.user,
    repos: data.repos,
    contributions: data.contributions ?? null,
    now,
  });
  return { analysis, skillModel, roles, strength, analyzedRepos };
}
