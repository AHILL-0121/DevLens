import axios from "axios";
import type { ContributionStats, GitHubData, GitHubRepo, GitHubUser } from "@/types/profile";

const BASE_URL = "https://api.github.com";

/** Hard cap on repos fetched per account (S-03). */
export const MAX_REPOS = 300;
const PER_PAGE = 100;
const LANG_CONCURRENCY = 5;
/** Number of top repos for which we look at root files + manifests. */
const FILE_SCAN_REPOS = 8;
const MANIFEST_NAMES = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "Gemfile",
];
const MAX_MANIFEST_CHARS = 60_000;

const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function isValidUsername(username: unknown): username is string {
  return typeof username === "string" && USERNAME_RE.test(username);
}

export type GitHubErrorCode = "invalid_username" | "not_found" | "rate_limited" | "upstream";

export class GitHubError extends Error {
  code: GitHubErrorCode;
  status?: number;
  constructor(code: GitHubErrorCode, message: string, status?: number) {
    super(message);
    this.name = "GitHubError";
    this.code = code;
    this.status = status;
  }
}

function assertUsername(username: string): void {
  if (!isValidUsername(username)) {
    throw new GitHubError("invalid_username", "Invalid GitHub username");
  }
}

/** Minimal HTTP surface so tests can inject a fake. */
export interface GitHubHttp {
  get(
    url: string,
    config?: { params?: Record<string, unknown>; headers?: Record<string, string> },
  ): Promise<{ data: any; headers?: any }>;
  post(url: string, body: unknown): Promise<{ data: any }>;
}

function defaultHttp(token?: string): GitHubHttp {
  // The token is read server-side only and never serialised into any result.
  return axios.create({
    baseURL: BASE_URL,
    timeout: 12_000,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  }) as unknown as GitHubHttp;
}

let sharedHttp: GitHubHttp | null = null;
function getHttp(): GitHubHttp {
  if (!sharedHttp) sharedHttp = defaultHttp(process.env.GITHUB_TOKEN);
  return sharedHttp;
}

function mapError(error: any, what: string): GitHubError {
  if (error instanceof GitHubError) return error;
  const status = error?.response?.status;
  if (status === 404) return new GitHubError("not_found", `${what} not found`, 404);
  if (status === 403 || status === 429) {
    return new GitHubError("rate_limited", "GitHub API rate limit reached. Try again later.", status);
  }
  const msg = error instanceof Error ? error.message : "unknown error";
  return new GitHubError("upstream", `Failed to fetch ${what}: ${msg}`, status);
}

export async function fetchGitHubUser(username: string, http: GitHubHttp = getHttp()): Promise<GitHubUser> {
  assertUsername(username);
  try {
    const response = await http.get(`/users/${encodeURIComponent(username)}`);
    return response.data;
  } catch (error) {
    const e = mapError(error, `GitHub user '${username}'`);
    throw e;
  }
}

export interface PagedRepos {
  repos: GitHubRepo[];
  truncated: boolean;
}

export async function fetchUserReposPaged(
  username: string,
  http: GitHubHttp = getHttp(),
  max: number = MAX_REPOS,
): Promise<PagedRepos> {
  assertUsername(username);
  try {
    const repos: GitHubRepo[] = [];
    let page = 1;
    let truncated = false;
    while (true) {
      const response = await http.get(`/users/${encodeURIComponent(username)}/repos`, {
        params: { per_page: PER_PAGE, page, sort: "pushed", direction: "desc", type: "owner" },
      });
      const batch: GitHubRepo[] = response.data;
      repos.push(...batch);
      if (repos.length >= max) {
        // Only truncated if we actually dropped something or a further page is likely.
        truncated = repos.length > max || batch.length === PER_PAGE;
        repos.length = Math.min(repos.length, max);
        break;
      }
      if (batch.length < PER_PAGE) break;
      page++;
    }
    return { repos, truncated };
  } catch (error) {
    throw mapError(error, `repositories for '${username}'`);
  }
}

/** Backward compatible: returns the repo array only. */
export async function fetchUserRepos(username: string): Promise<GitHubRepo[]> {
  return (await fetchUserReposPaged(username)).repos;
}

export async function fetchRepoLanguages(
  username: string,
  repoName: string,
  http: GitHubHttp = getHttp(),
): Promise<Record<string, number>> {
  try {
    assertUsername(username);
    const response = await http.get(
      `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/languages`,
    );
    return response.data && typeof response.data === "object" ? response.data : {};
  } catch {
    return {};
  }
}

/** Run `fn` over items with a concurrency limit; never rejects (fn errors -> undefined). */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i]);
      } catch {
        results[i] = undefined;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/** Fork / archived / empty repos are excluded from analysis (kept for display counts). */
export function isAnalyzable(repo: GitHubRepo): boolean {
  return !repo.fork && !repo.archived && !repo.disabled && !repo.is_template && repo.size > 0;
}

/** Root file listing + manifests for one repo. Tolerant of failure. */
async function scanRepoFiles(owner: string, repo: GitHubRepo, http: GitHubHttp): Promise<void> {
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/contents`;
  let listing: Array<{ name: string; type: string }> = [];
  try {
    const res = await http.get(base);
    if (Array.isArray(res.data)) listing = res.data;
  } catch {
    return;
  }
  const files = listing.map((f) => (f.type === "dir" ? `${f.name}/` : f.name));
  if (listing.some((f) => f.name === ".github" && f.type === "dir")) {
    try {
      const wf = await http.get(`${base}/.github/workflows`);
      if (Array.isArray(wf.data)) for (const f of wf.data) files.push(`.github/workflows/${f.name}`);
    } catch {
      /* no workflows */
    }
  }
  repo.root_files = files;

  const manifests: Record<string, string> = {};
  for (const name of MANIFEST_NAMES) {
    if (!listing.some((f) => f.name === name && f.type === "file")) continue;
    try {
      const res = await http.get(`${base}/${encodeURIComponent(name)}`, {
        headers: { Accept: "application/vnd.github.raw+json" },
      });
      if (typeof res.data === "string") manifests[name] = res.data.slice(0, MAX_MANIFEST_CHARS);
      else if (res.data && typeof res.data === "object" && name === "package.json") {
        manifests[name] = JSON.stringify(res.data).slice(0, MAX_MANIFEST_CHARS);
      }
    } catch {
      /* skip manifest */
    }
  }
  if (Object.keys(manifests).length) repo.manifests = manifests;
}

/** Longest run of consecutive calendar days (by date) with at least one contribution. */
export function longestStreak(days: { date: string; count: number }[]): number {
  const DAY_MS = 24 * 3600 * 1000;
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = Date.parse(`${d.date.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(t)) continue;
    if (d.count > 0) {
      run = prev !== null && Math.round((t - prev) / DAY_MS) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = t;
    } else {
      run = 0;
      prev = null;
    }
  }
  return best;
}

const CONTRIB_QUERY = `query($login:String!,$from:DateTime!,$to:DateTime!){
  user(login:$login){
    contributionsCollection(from:$from,to:$to){
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalIssueContributions
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } }
    }
  }
}`;

/** GraphQL contributions for the last 12 months. Needs a token; returns null otherwise. */
export async function fetchContributions(
  username: string,
  http: GitHubHttp,
  hasToken: boolean,
  now: Date = new Date(),
): Promise<ContributionStats | null> {
  if (!hasToken) return null;
  assertUsername(username);
  const to = now;
  const from = new Date(now.getTime() - 365 * 24 * 3600 * 1000);
  try {
    const res = await http.post("/graphql", {
      query: CONTRIB_QUERY,
      variables: { login: username, from: from.toISOString(), to: to.toISOString() },
    });
    const c = res.data?.data?.user?.contributionsCollection;
    if (!c) return null;
    const days: { date: string; count: number }[] = [];
    for (const w of c.contributionCalendar?.weeks ?? []) {
      for (const d of w.contributionDays ?? []) {
        if (typeof d?.date !== "string") continue;
        days.push({ date: d.date.slice(0, 10), count: Math.max(0, Number(d.contributionCount) || 0) });
      }
    }
    days.sort((a, b) => a.date.localeCompare(b.date));
    const activeDays = days.filter((d) => d.count > 0).length;
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      totalCommits: c.totalCommitContributions ?? 0,
      totalPullRequests: c.totalPullRequestContributions ?? 0,
      totalReviews: c.totalPullRequestReviewContributions ?? 0,
      totalIssues: c.totalIssueContributions ?? 0,
      totalContributions: c.contributionCalendar?.totalContributions ?? 0,
      activeDays,
      longestStreak: longestStreak(days),
      days,
    };
  } catch {
    return null;
  }
}

export interface FetchOptions {
  token?: string;
  http?: GitHubHttp;
  now?: Date;
  /** skip root-file / manifest scans (saves API calls) */
  skipFileScan?: boolean;
}

/**
 * One-stop fetch: user, repos (capped), language bytes, top-repo files/manifests and
 * (with a token) the contributions collection. Degrades gracefully and records `notes`.
 */
export async function fetchGitHubData(username: string, opts: FetchOptions = {}): Promise<GitHubData> {
  assertUsername(username);
  const token = opts.token ?? process.env.GITHUB_TOKEN;
  const http = opts.http ?? (opts.token ? defaultHttp(opts.token) : getHttp());
  const notes: string[] = [];

  const user = await fetchGitHubUser(username, http);
  const { repos, truncated } = await fetchUserReposPaged(username, http);
  if (truncated)
    notes.push(
      `Account has more than ${MAX_REPOS} repositories; analyzed the ${MAX_REPOS} most recently pushed.`,
    );

  const analyzable = repos.filter(isAnalyzable);
  const langResults = await mapLimit(analyzable, LANG_CONCURRENCY, (r) =>
    fetchRepoLanguages(user.login, r.name, http),
  );
  let langFailures = 0;
  analyzable.forEach((r, i) => {
    const l = langResults[i];
    if (l && Object.keys(l).length) r.languages = l;
    else langFailures++;
  });
  if (langFailures > 0 && analyzable.length > 0) {
    notes.push(
      `Language bytes unavailable for ${langFailures} of ${analyzable.length} repos; fell back to primary language.`,
    );
  }

  if (!opts.skipFileScan) {
    const top = [...analyzable]
      .sort((a, b) => (b.pushed_at ?? b.updated_at).localeCompare(a.pushed_at ?? a.updated_at))
      .slice(0, FILE_SCAN_REPOS);
    await mapLimit(top, LANG_CONCURRENCY, (r) => scanRepoFiles(user.login, r, http));
    notes.push(
      `Repo file checks (README/tests/CI/manifests) only run for the ${top.length} most recently pushed repos.`,
    );
  }

  const contributions = await fetchContributions(user.login, http, Boolean(token), opts.now);
  if (!token)
    notes.push(
      "No GITHUB_TOKEN configured: commit/PR/review activity unavailable; activity is estimated from repo push dates.",
    );
  else if (!contributions)
    notes.push("Contribution data could not be fetched; activity is estimated from repo push dates.");

  return { user, repos, truncated, fetchedRepoCount: repos.length, contributions, notes };
}

export async function checkRateLimit(): Promise<{
  remaining: number;
  limit: number;
  resetTime: Date;
}> {
  try {
    const response = await getHttp().get("/rate_limit");
    const { remaining, limit } = response.data.rate;
    const resetTime = new Date(response.data.rate.reset * 1000);
    return { remaining, limit, resetTime };
  } catch {
    return { remaining: 60, limit: 60, resetTime: new Date() };
  }
}
