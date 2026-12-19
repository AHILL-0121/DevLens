/**
 * Repo doctor + next moves. Everything here is deterministic: a "move" is a concrete change
 * (add a license, add CI, ...) applied to a hypothetical copy of the data, and its point value
 * is the difference between two real runs of calculateProfileStrength. Nothing is estimated by
 * hand or invented; a move that would not change the score is not reported.
 */
import type { ContributionStats, GitHubRepo, GitHubUser } from "@/types/profile";
import { isAnalyzable } from "@/lib/github";
import { calculateProfileStrength, repoQualityScore } from "@/lib/profileStrength";

export interface StrengthState {
  user: GitHubUser;
  repos: GitHubRepo[];
  contributions?: ContributionStats | null;
  now?: Date;
}

export type RepoItemId = "readme" | "license" | "description" | "tests" | "ci" | "topics" | "homepage";

interface Item {
  id: RepoItemId;
  label: string;
  action: string;
  /** whether the item is observably missing on this repo (unknown file listings are never "missing") */
  missing: (r: GitHubRepo) => boolean;
  apply: (r: GitHubRepo) => GitHubRepo;
}

const filesKnown = (r: GitHubRepo) => Array.isArray(r.root_files);
const has = (r: GitHubRepo, re: RegExp) => (r.root_files ?? []).some((f) => re.test(f));

const ITEMS: Item[] = [
  {
    id: "readme",
    label: "README",
    action: "Add a README that says what it does and how to run it",
    missing: (r) => filesKnown(r) && !has(r, /^readme(\.|$)/i),
    apply: (r) => ({ ...r, root_files: [...(r.root_files ?? []), "README.md"] }),
  },
  {
    id: "license",
    label: "License",
    action: "Add a license file",
    missing: (r) => !(r.license && (r.license.spdx_id || r.license.key || r.license.name)),
    apply: (r) => ({ ...r, license: { key: "mit", spdx_id: "MIT", name: "MIT License" } }),
  },
  {
    id: "description",
    label: "Description",
    action: "Write a one-line description (15+ characters)",
    missing: (r) => !(r.description && r.description.trim().length >= 15),
    apply: (r) => ({ ...r, description: "A short description of the project." }),
  },
  {
    id: "tests",
    label: "Tests",
    action: "Add a tests directory with at least one test",
    missing: (r) =>
      filesKnown(r) &&
      !has(
        r,
        /^(tests?|__tests__|spec|specs|e2e|cypress)\/?$|(^|\/)(jest|vitest|pytest|playwright|cypress)\.config|^pytest\.ini$|^tox\.ini$/i,
      ),
    apply: (r) => ({ ...r, root_files: [...(r.root_files ?? []), "tests/"] }),
  },
  {
    id: "ci",
    label: "CI",
    action: "Add a CI workflow that runs the tests",
    missing: (r) =>
      filesKnown(r) &&
      !has(r, /^\.github\/workflows\/|^\.travis\.yml$|^\.circleci\/|^jenkinsfile$|^\.gitlab-ci\.yml$/i),
    apply: (r) => ({ ...r, root_files: [...(r.root_files ?? []), ".github/workflows/ci.yml"] }),
  },
  {
    id: "topics",
    label: "Topics",
    action: "Add repository topics",
    missing: (r) => (r.topics?.length ?? 0) === 0,
    apply: (r) => ({ ...r, topics: [...(r.topics ?? []), "project"] }),
  },
  {
    id: "homepage",
    label: "Homepage",
    action: "Link a homepage or demo",
    missing: (r) => !r.homepage,
    apply: (r) => ({ ...r, homepage: "https://example.com" }),
  },
];

const rawTotal = (s: StrengthState) => {
  const st = calculateProfileStrength({
    user: s.user,
    repos: s.repos,
    contributions: s.contributions,
    now: s.now,
  });
  return { st, sum: st.components.reduce((a, c) => a + c.points, 0) };
};
const r1 = (n: number) => Math.round(n * 10) / 10;

const withRepo = (s: StrengthState, name: string, f: (r: GitHubRepo) => GitHubRepo): StrengthState => ({
  ...s,
  repos: s.repos.map((r) => (r.name === name ? f(r) : r)),
});

export interface RepoMissingItem {
  id: RepoItemId;
  label: string;
  action: string;
  /** profile-strength points gained by fixing this alone (0 means it does not move the score) */
  points: number;
}

export interface RepoDoctorEntry {
  name: string;
  url: string;
  missing: RepoMissingItem[];
  /** points gained if every missing item on this repo is fixed */
  expectedPointsAll: number;
}

/** Ordered checklist for one repo: what is missing, highest score impact first. */
export function suggestReadmeImprovements(repo: GitHubRepo, state: StrengthState): RepoMissingItem[] {
  const base = rawTotal(state).sum;
  const out: RepoMissingItem[] = [];
  for (const it of ITEMS) {
    if (!it.missing(repo)) continue;
    const gain = rawTotal(withRepo(state, repo.name, it.apply)).sum - base;
    out.push({ id: it.id, label: it.label, action: it.action, points: r1(Math.max(0, gain)) });
  }
  const order = ITEMS.map((i) => i.id);
  return out.sort((a, b) => b.points - a.points || order.indexOf(a.id) - order.indexOf(b.id));
}

export function repoDoctor(topRepos: GitHubRepo[], state: StrengthState): RepoDoctorEntry[] {
  return topRepos.map((repo) => {
    const missing = suggestReadmeImprovements(repo, state);
    const all = ITEMS.filter((i) => i.missing(repo)).reduce((r, it) => it.apply(r), repo);
    const base = rawTotal(state).sum;
    const gain = missing.length ? rawTotal(withRepo(state, repo.name, () => all)).sum - base : 0;
    return { name: repo.name, url: repo.html_url, missing, expectedPointsAll: r1(Math.max(0, gain)) };
  });
}

export interface NextMove {
  text: string;
  /** profile-strength points this move adds on its own (real recomputation, never hand-set) */
  points: number;
  kind: "repo" | "profile";
  repo?: string;
  url?: string;
}

export interface NextMovesResult {
  moves: NextMove[];
  /** profile strength reachable if every listed move is done, capped at 100 */
  reachable: number;
  current: number;
}

interface Candidate extends NextMove {
  apply: (s: StrengthState) => StrengthState;
}

/** Highest-impact concrete moves with real point values. */
export function computeNextMoves(
  state: StrengthState,
  opts: { max?: number; maxRepos?: number } = {},
): NextMovesResult {
  const max = opts.max ?? 5;
  const { st: current, sum: baseSum } = rawTotal(state);
  const cands: Candidate[] = [];
  const consider = (c: Candidate) => {
    const gain = rawTotal(c.apply(state)).sum - baseSum;
    if (gain >= 0.1) cands.push({ ...c, points: r1(gain) });
  };

  const repos = state.repos
    .filter(isAnalyzable)
    .sort(
      (a, b) =>
        b.stargazers_count - a.stargazers_count ||
        repoQualityScore(b).score - repoQualityScore(a).score ||
        a.name.localeCompare(b.name),
    )
    .slice(0, opts.maxRepos ?? 12);
  for (const repo of repos) {
    for (const it of ITEMS) {
      if (!it.missing(repo)) continue;
      consider({
        text: `${it.action} in ${repo.name}`,
        points: 0,
        kind: "repo",
        repo: repo.name,
        url: repo.html_url,
        apply: (s) => withRepo(s, repo.name, it.apply),
      });
    }
  }
  const u = state.user;
  if (!(u.bio && u.bio.trim().length >= 20))
    consider({
      text: "Write a profile bio of at least 20 characters",
      points: 0,
      kind: "profile",
      apply: (s) => ({
        ...s,
        user: { ...s.user, bio: "A short bio describing what I build and care about." },
      }),
    });
  if (!(u.blog && u.blog.trim()))
    consider({
      text: "Add a website or portfolio link",
      points: 0,
      kind: "profile",
      apply: (s) => ({ ...s, user: { ...s.user, blog: "https://example.com" } }),
    });
  if (!u.location)
    consider({
      text: "Add a location",
      points: 0,
      kind: "profile",
      apply: (s) => ({ ...s, user: { ...s.user, location: "Earth" } }),
    });
  if (!(u.name && u.name.trim()))
    consider({
      text: "Set a display name",
      points: 0,
      kind: "profile",
      apply: (s) => ({ ...s, user: { ...s.user, name: "Name" } }),
    });

  cands.sort((a, b) => b.points - a.points || a.text.localeCompare(b.text));
  // at most two moves of the same kind (e.g. "link a homepage") so the list stays varied
  const perKind = new Map<string, number>();
  const chosen: Candidate[] = [];
  for (const c of cands) {
    const key = c.kind === "repo" ? c.text.split(" in ")[0] : c.text;
    if ((perKind.get(key) ?? 0) >= 2) continue;
    perKind.set(key, (perKind.get(key) ?? 0) + 1);
    chosen.push(c);
    if (chosen.length >= max) break;
  }
  const after = chosen.reduce((s, c) => c.apply(s), state);
  const reachable = Math.min(
    100,
    Math.max(
      current.total,
      calculateProfileStrength({
        user: after.user,
        repos: after.repos,
        contributions: after.contributions,
        now: after.now,
      }).total,
    ),
  );
  return {
    moves: chosen.map(({ apply: _a, ...m }) => m),
    reachable,
    current: current.total,
  };
}
