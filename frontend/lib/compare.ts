/**
 * Side-by-side comparison of two analyzed profiles. Pure: takes two AnalysisBundle-like inputs
 * and returns data + plain-language differences computed by rules (no model involved).
 */
import type { FullAnalysis } from "@/lib/analyzer";
import type { Seniority } from "@/lib/seniority";
import type { GitHubUser, SkillEntry } from "@/types/profile";
import { heldSkills } from "@/lib/skillModel";
import { rankRoles } from "@/lib/roleMatcher";

export interface CompareSide {
  data: { user: GitHubUser };
  full: FullAnalysis;
  seniority: Seniority;
}

export interface SkillSide {
  proficiency: number;
  confidence: number;
  repos: number;
  evidence: { repo?: string; detail: string }[];
}
export interface SharedSkill {
  id: string;
  name: string;
  category: string;
  a: SkillSide;
  b: SkillSide;
}
export interface UniqueSkill extends SkillSide {
  id: string;
  name: string;
  category: string;
}

export interface CompareStat {
  label: string;
  a: number | null;
  b: number | null;
}

export interface CompareResult {
  a: {
    login: string;
    name: string | null;
    avatar: string;
    seniority: Pick<Seniority, "range" | "confidence">;
  };
  b: {
    login: string;
    name: string | null;
    avatar: string;
    seniority: Pick<Seniority, "range" | "confidence">;
  };
  stats: CompareStat[];
  strength: {
    a: number;
    b: number;
    components: { id: string; name: string; max: number; a: number; b: number }[];
  };
  languages: { a: { name: string; pct: number }[]; b: { name: string; pct: number }[] };
  skills: { shared: SharedSkill[]; onlyA: UniqueSkill[]; onlyB: UniqueSkill[] };
  roles: {
    a: { roleId: string; role: string; score: number }[];
    b: { roleId: string; role: string; score: number }[];
  };
  differences: string[];
}

const side = (s: SkillEntry): SkillSide => ({
  proficiency: s.proficiency,
  confidence: Math.round(s.confidence * 100) / 100,
  repos: s.repoCount,
  evidence: s.evidence.slice(0, 3).map((e) => ({ repo: e.repo, detail: e.detail })),
});

const num = (n: number) => n.toLocaleString("en-US");

export function compareProfiles(A: CompareSide, B: CompareSide): CompareResult {
  const la = A.data.user.login;
  const lb = B.data.user.login;
  const heldA = new Map(heldSkills(A.full.skillModel, 2).map((s) => [s.id, s] as const));
  const heldB = new Map(heldSkills(B.full.skillModel, 2).map((s) => [s.id, s] as const));

  const shared: SharedSkill[] = [];
  const onlyA: UniqueSkill[] = [];
  const onlyB: UniqueSkill[] = [];
  for (const [id, sa] of heldA) {
    const sb = heldB.get(id);
    if (sb) shared.push({ id, name: sa.name, category: sa.category, a: side(sa), b: side(sb) });
    else onlyA.push({ id, name: sa.name, category: sa.category, ...side(sa) });
  }
  for (const [id, sb] of heldB)
    if (!heldA.has(id)) onlyB.push({ id, name: sb.name, category: sb.category, ...side(sb) });
  shared.sort(
    (x, y) =>
      y.a.proficiency + y.b.proficiency - (x.a.proficiency + x.b.proficiency) || x.name.localeCompare(y.name),
  );
  onlyA.sort((x, y) => y.proficiency - x.proficiency || y.repos - x.repos || x.name.localeCompare(y.name));
  onlyB.sort((x, y) => y.proficiency - x.proficiency || y.repos - x.repos || x.name.localeCompare(y.name));

  const ca = A.full.analysis.contributions;
  const cb = B.full.analysis.contributions;
  const stats: CompareStat[] = [
    { label: "Original repos", a: A.full.analysis.totalRepos, b: B.full.analysis.totalRepos },
    { label: "Stars received", a: A.full.analysis.totalStars, b: B.full.analysis.totalStars },
    { label: "Followers", a: A.data.user.followers, b: B.data.user.followers },
    { label: "Commits, 12 mo", a: ca?.totalCommits ?? null, b: cb?.totalCommits ?? null },
    { label: "Pull requests, 12 mo", a: ca?.totalPullRequests ?? null, b: cb?.totalPullRequests ?? null },
    { label: "Reviews, 12 mo", a: ca?.totalReviews ?? null, b: cb?.totalReviews ?? null },
  ];

  const sa = A.full.strength;
  const sb = B.full.strength;
  const components = sa.components.map((c, i) => ({
    id: c.id,
    name: c.name,
    max: c.max,
    a: c.points,
    b: sb.components[i]?.points ?? 0,
  }));
  const lang = (x: CompareSide) =>
    Object.entries(x.full.analysis.languageDistribution)
      .sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))
      .slice(0, 5)
      .map(([name, pct]) => ({ name, pct }));
  const rolesOf = (x: CompareSide) =>
    rankRoles(x.full.skillModel).map((r) => ({ roleId: r.roleId ?? r.role, role: r.role, score: r.score }));
  const rolesA = rolesOf(A);
  const rolesB = rolesOf(B);

  const result: CompareResult = {
    a: {
      login: la,
      name: A.data.user.name,
      avatar: A.data.user.avatar_url,
      seniority: { range: A.seniority.range, confidence: A.seniority.confidence },
    },
    b: {
      login: lb,
      name: B.data.user.name,
      avatar: B.data.user.avatar_url,
      seniority: { range: B.seniority.range, confidence: B.seniority.confidence },
    },
    stats,
    strength: { a: sa.total, b: sb.total, components },
    languages: { a: lang(A), b: lang(B) },
    skills: { shared, onlyA, onlyB },
    roles: { a: rolesA, b: rolesB },
    differences: [],
  };
  result.differences = describeDifferences(result);
  return result;
}

/** Plain-language differences, each derived from numbers in the result and nothing else. */
export function describeDifferences(r: CompareResult): string[] {
  const la = r.a.login;
  const lb = r.b.login;
  const out: string[] = [];

  const d = r.strength.a - r.strength.b;
  if (Math.abs(d) < 5) out.push(`Profile strength is close: ${la} ${r.strength.a}, ${lb} ${r.strength.b}.`);
  else
    out.push(
      `${d > 0 ? la : lb} has the higher profile strength (${d > 0 ? r.strength.a : r.strength.b} vs ${d > 0 ? r.strength.b : r.strength.a}).`,
    );

  const gaps = r.strength.components
    .map((c) => ({ c, diff: c.a - c.b }))
    .filter((x) => Math.abs(x.diff) >= 3)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))
    .slice(0, 2);
  for (const { c, diff } of gaps)
    out.push(
      `${diff > 0 ? la : lb} is ahead on ${c.name.toLowerCase()} (${Math.max(c.a, c.b)} vs ${Math.min(c.a, c.b)} of ${c.max}).`,
    );

  for (const s of r.stats) {
    if (s.a === null || s.b === null || s.a === s.b) continue;
    const hi = Math.max(s.a, s.b);
    const lo = Math.min(s.a, s.b);
    // only call out clear gaps: at least 2x and a non-trivial amount
    if (hi >= 10 && hi >= lo * 2)
      out.push(
        `${s.a > s.b ? la : lb} has ${hi >= 100 && lo > 0 ? `${(hi / lo).toFixed(1)}x` : "more"} ${s.label.toLowerCase()} (${num(s.a)} vs ${num(s.b)}).`,
      );
  }

  const topA = r.languages.a[0];
  const topB = r.languages.b[0];
  if (topA && topB && topA.name !== topB.name)
    out.push(
      `Their main languages differ: ${la} writes mostly ${topA.name} (${topA.pct}%), ${lb} mostly ${topB.name} (${topB.pct}%).`,
    );
  else if (topA && topB) out.push(`Both write mostly ${topA.name} (${topA.pct}% vs ${topB.pct}%).`);

  const list = (xs: { name: string }[]) =>
    xs
      .slice(0, 3)
      .map((x) => x.name)
      .join(", ");
  if (r.skills.shared.length)
    out.push(`${r.skills.shared.length} skills in common, strongest: ${list(r.skills.shared)}.`);
  if (r.skills.onlyA.length) out.push(`Only ${la} shows evidence for ${list(r.skills.onlyA)}.`);
  if (r.skills.onlyB.length) out.push(`Only ${lb} shows evidence for ${list(r.skills.onlyB)}.`);

  const ra = r.roles.a[0];
  const rb = r.roles.b[0];
  if (ra && rb) {
    if (ra.roleId !== rb.roleId)
      out.push(
        `Best role fit differs: ${la} is closest to ${ra.role} (${ra.score}), ${lb} to ${rb.role} (${rb.score}).`,
      );
    else out.push(`Both fit ${ra.role} best (${ra.score} vs ${rb.score}).`);
  }
  if (r.a.seniority.range !== r.b.seniority.range)
    out.push(
      `Estimated seniority range differs (${r.a.seniority.range} vs ${r.b.seniority.range}); this is a hedged estimate, not a verdict.`,
    );
  return out;
}
