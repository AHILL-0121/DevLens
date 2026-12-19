/**
 * FactSheet: numbered, typed, citable facts built from the deterministic analysis.
 *
 * SHAPE (consumed by lib/insights.ts and the LLM agent)
 * -----------------------------------------------------
 *   FactSheet {
 *     version: "1"
 *     username: string
 *     facts: Fact[]            // ids "F1".."Fn", stable order
 *     hash: string             // hash of facts (for caching by (factsHash, promptVersion, model))
 *   }
 *   Fact {
 *     id: "F3"
 *     kind: "profile" | "repo" | "language" | "skill" | "role" | "activity" | "strength" | "caveat"
 *     text: string             // one self-contained English sentence, safe to quote
 *     values: Record<string, number | string>   // every number used in `text` appears here
 *     sources: { repo?: string; url?: string }[]
 *   }
 *
 * Rules: every number in a generated claim must appear in the `values` of a cited fact.
 * Untrusted strings (repo descriptions) are NEVER put into `text`; only names, counts and
 * taxonomy names are. `caveat` facts describe missing data and should be surfaced, not hidden.
 */
import type {
  GitHubRepo,
  GitHubUser,
  ProfileAnalysis,
  ProfileStrength,
  RoleMatch,
  SkillModel,
} from "@/types/profile";
import { heldSkills } from "@/lib/skillModel";
import type { Seniority } from "@/lib/seniority";

export type FactKind =
  "profile" | "repo" | "language" | "skill" | "role" | "activity" | "strength" | "caveat";
export type FactValue = number | string;

export interface FactSource {
  repo?: string;
  url?: string;
}

export interface Fact {
  id: string;
  kind: FactKind;
  text: string;
  values: Record<string, FactValue>;
  sources: FactSource[];
}

export interface FactSheet {
  version: "1";
  username: string;
  facts: Fact[];
  hash: string;
}

export interface FactInput {
  user: GitHubUser;
  analysis: ProfileAnalysis;
  skillModel: SkillModel;
  roles: RoleMatch[];
  strength: ProfileStrength;
  /** analyzable repos (non-fork etc.) */
  repos: GitHubRepo[];
  seniority?: Seniority;
}

/** FNV-1a 32-bit, hex. Portable (no node:crypto) and deterministic. */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const plural = (n: number, w: string) =>
  `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;

export function buildFactSheet(input: FactInput): FactSheet {
  const { user, analysis, skillModel, roles, strength, repos, seniority } = input;
  const facts: Fact[] = [];
  const add = (
    kind: FactKind,
    text: string,
    values: Record<string, FactValue>,
    sources: FactSource[] = [],
  ) => {
    facts.push({ id: `F${facts.length + 1}`, kind, text, values, sources });
  };
  const profileUrl = `https://github.com/${user.login}`;

  add(
    "profile",
    `${user.login} has ${plural(user.public_repos, "public repository")} on GitHub, ${plural(user.followers, "follower")}, and joined in ${user.created_at.slice(0, 4)}.`,
    {
      publicRepos: user.public_repos,
      followers: user.followers,
      joinedYear: Number(user.created_at.slice(0, 4)),
    },
    [{ url: profileUrl }],
  );

  add(
    "repo",
    `${plural(analysis.totalRepos, "original repository")} were analyzed after excluding ${plural(analysis.forksCount ?? 0, "fork")}, ${plural(analysis.archivedCount ?? 0, "archived repo")} and ${plural(analysis.emptyCount ?? 0, "empty repo")}.`,
    {
      analyzed: analysis.totalRepos,
      forks: analysis.forksCount ?? 0,
      archived: analysis.archivedCount ?? 0,
      empty: analysis.emptyCount ?? 0,
    },
    [{ url: `${profileUrl}?tab=repositories` }],
  );

  if (analysis.totalStars > 0) {
    add(
      "repo",
      `Original repositories have ${plural(analysis.totalStars, "star")} in total.`,
      { stars: analysis.totalStars },
      [{ url: profileUrl }],
    );
  }

  for (const r of analysis.topRepos ?? []) {
    if (r.stars <= 0 && (analysis.topRepos ?? []).indexOf(r) > 1) continue;
    add(
      "repo",
      `Repository ${r.name}${r.language ? ` (${r.language})` : ""} has ${plural(r.stars, "star")}.`,
      { stars: r.stars, ...(r.language ? { language: r.language } : {}) },
      [{ repo: r.name, url: r.url }],
    );
  }

  const dist = Object.entries(analysis.languageDistribution)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  for (const [lang, pct] of dist) {
    add(
      "language",
      `${lang} makes up ${pct}% of the code ${analysis.bytesBased ? "by bytes" : "by repository primary language"} across analyzed repositories.`,
      { language: lang, percent: pct, basis: analysis.bytesBased ? "bytes" : "repo-count" },
      [{ url: profileUrl }],
    );
  }

  for (const s of heldSkills(skillModel, 2).slice(0, 12)) {
    const repoNames = Array.from(
      new Set(s.evidence.filter((e) => e.repo).map((e) => e.repo as string)),
    ).slice(0, 3);
    add(
      "skill",
      `${s.name} shows evidence in ${plural(s.repoCount, "repository")} (proficiency ${s.proficiency} of 4, confidence ${Math.round(s.confidence * 100)}%).`,
      {
        skill: s.id,
        proficiency: s.proficiency,
        repos: s.repoCount,
        confidencePct: Math.round(s.confidence * 100),
      },
      repoNames.map((n) => ({ repo: n, url: repos.find((r) => r.name === n)?.html_url })),
    );
  }

  for (const r of roles.slice(0, 3)) {
    add(
      "role",
      `Match for ${r.role} is ${r.score} of 100; evidenced: ${r.matched.slice(0, 5).join(", ") || "none"}; missing: ${r.missing.slice(0, 5).join(", ") || "none"}.`,
      { roleId: r.roleId ?? r.role, score: r.score, matched: r.matched.length, missing: r.missing.length },
      [],
    );
  }

  const c = analysis.contributions;
  if (c) {
    add(
      "activity",
      `In the last 12 months there were ${plural(c.totalCommits, "commit")}, ${plural(c.totalPullRequests, "pull request")}, ${plural(c.totalReviews, "review")} and ${plural(c.activeDays, "active day")}.`,
      {
        commits: c.totalCommits,
        pullRequests: c.totalPullRequests,
        reviews: c.totalReviews,
        activeDays: c.activeDays,
      },
      [{ url: profileUrl }],
    );
  }
  add(
    "activity",
    `${plural(analysis.recentActivity, "analyzed repository")} had a push in the last 6 months.`,
    { recentRepos: analysis.recentActivity },
    [],
  );

  add(
    "strength",
    `Profile strength is ${strength.total} of 100 (rubric v${strength.rubricVersion}, label: ${strength.label}).`,
    {
      total: strength.total,
      rubricVersion: strength.rubricVersion,
      coveragePct: Math.round(strength.coverage * 100),
    },
    [],
  );
  for (const comp of strength.components) {
    add(
      "strength",
      `${comp.name} scores ${comp.points} of ${comp.max}.`,
      { component: comp.id, points: comp.points, max: comp.max },
      [],
    );
  }

  if (seniority && seniority.low) {
    add(
      "strength",
      `Public evidence is consistent with a ${seniority.range} range (a hedged estimate, not a verdict; confidence ${seniority.confidence}).`,
      { seniorityRange: seniority.range, seniorityConfidence: seniority.confidence },
      [],
    );
  }

  if (analysis.truncated)
    add(
      "caveat",
      `Only the ${analysis.fetchedRepos} most recently pushed repositories were analyzed; the account has more.`,
      { fetched: analysis.fetchedRepos ?? 0 },
    );
  for (const n of analysis.dataNotes ?? []) add("caveat", n, {});
  if (strength.unavailable.length)
    add(
      "caveat",
      `These strength signals could not be measured and scored 0: ${strength.unavailable.join(", ")}.`,
      { count: strength.unavailable.length },
    );
  if (analysis.totalRepos === 0)
    add("caveat", "No original, non-empty repositories were available to analyze.", { analyzed: 0 });

  const hash = hashString(JSON.stringify(facts.map((f) => [f.kind, f.text, f.values])));
  return { version: "1", username: user.login, facts, hash };
}
