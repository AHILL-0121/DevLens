import { describe, expect, it } from "vitest";
import {
  fetchContributions,
  fetchGitHubData,
  longestStreak,
  fetchUserReposPaged,
  GitHubError,
  isAnalyzable,
  isValidUsername,
  mapLimit,
  type GitHubHttp,
} from "@/lib/github";

describe("isValidUsername", () => {
  it("accepts real logins", () => {
    for (const u of ["octocat", "a", "a-b-c", "User123", "x".repeat(39)])
      expect(isValidUsername(u), u).toBe(true);
  });
  it("rejects path-altering and malformed input (S-01)", () => {
    for (const u of [
      "",
      "-bad",
      "bad-" + "x".repeat(40),
      "a/b",
      "..",
      "a?b",
      "a#b",
      "a b",
      "a%2Fb",
      "x".repeat(40),
      "ünï",
      "a\nb",
    ])
      expect(isValidUsername(u), u).toBe(false);
    expect(isValidUsername(undefined)).toBe(false);
    expect(isValidUsername(42)).toBe(false);
  });
  it("fetchGitHubData throws a typed error before any request", async () => {
    let called = false;
    const http: GitHubHttp = {
      get: async () => {
        called = true;
        return { data: {} };
      },
      post: async () => ({ data: {} }),
    };
    await expect(fetchGitHubData("../etc", { http })).rejects.toMatchObject({
      code: "invalid_username",
      name: "GitHubError",
    });
    expect(called).toBe(false);
    await expect(fetchGitHubData("../etc", { http })).rejects.toBeInstanceOf(GitHubError);
  });
});

const repo = (i: number) => ({
  id: i,
  name: `r${i}`,
  size: 10,
  fork: false,
  archived: false,
  stargazers_count: 0,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: "2025-01-01T00:00:00Z",
  topics: [],
});

describe("pagination cap (S-03)", () => {
  it("stops at 300 repos and flags truncation", async () => {
    const pages: string[] = [];
    const http: GitHubHttp = {
      get: async (url, cfg) => {
        const page = Number(cfg?.params?.page);
        pages.push(`${url}?page=${page}`);
        return { data: Array.from({ length: 100 }, (_, i) => repo((page - 1) * 100 + i)) };
      },
      post: async () => ({ data: {} }),
    };
    const r = await fetchUserReposPaged("octocat", http);
    expect(r.repos.length).toBe(300);
    expect(r.truncated).toBe(true);
    expect(pages.length).toBe(3);
    expect(pages[0]).toContain("/users/octocat/repos");
  });
  it("not truncated for small accounts", async () => {
    const http: GitHubHttp = {
      get: async () => ({ data: [repo(1), repo(2)] }),
      post: async () => ({ data: {} }),
    };
    expect(await fetchUserReposPaged("octocat", http)).toMatchObject({ truncated: false });
  });
});

describe("fetchGitHubData degradation", () => {
  it("works without a token, fetches language bytes tolerant of failures, notes missing contributions", async () => {
    const old = process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;
    const http: GitHubHttp = {
      get: async (url) => {
        if (url === "/users/octocat")
          return {
            data: {
              login: "octocat",
              public_repos: 2,
              followers: 1,
              following: 0,
              created_at: "2020-01-01T00:00:00Z",
              avatar_url: "",
              name: null,
              bio: null,
            },
          };
        if (url === "/users/octocat/repos")
          return {
            data: [
              { ...repo(1), name: "good" },
              { ...repo(2), name: "bad" },
              { ...repo(3), name: "forked", fork: true },
            ],
          };
        if (url.endsWith("/good/languages")) return { data: { TypeScript: 1000 } };
        if (url.endsWith("/bad/languages")) throw new Error("boom");
        throw new Error("not found");
      },
      post: async () => {
        throw new Error("no graphql");
      },
    };
    const d = await fetchGitHubData("octocat", { http, skipFileScan: true });
    expect(d.repos.find((r) => r.name === "good")?.languages).toEqual({ TypeScript: 1000 });
    expect(d.repos.find((r) => r.name === "bad")?.languages).toBeUndefined();
    expect(d.contributions).toBeNull();
    expect(d.notes.join(" ")).toMatch(/GITHUB_TOKEN/);
    expect(JSON.stringify(d)).not.toMatch(/Bearer/);
    if (old !== undefined) process.env.GITHUB_TOKEN = old;
  });
});

describe("helpers", () => {
  it("mapLimit respects the concurrency limit and survives errors", async () => {
    let active = 0,
      peak = 0;
    const res = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (n === 4) throw new Error("x");
      return n * 2;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(res).toEqual([2, 4, 6, undefined, 10, 12, 14, 16]);
  });
  it("isAnalyzable excludes forks/archived/empty/templates", () => {
    const base: any = { size: 10 };
    expect(isAnalyzable(base)).toBe(true);
    expect(isAnalyzable({ ...base, fork: true })).toBe(false);
    expect(isAnalyzable({ ...base, archived: true })).toBe(false);
    expect(isAnalyzable({ ...base, size: 0 })).toBe(false);
    expect(isAnalyzable({ ...base, is_template: true })).toBe(false);
  });
});

describe("fetchContributions (contribution calendar)", () => {
  const NOW = new Date("2026-12-01T00:00:00Z");
  const gql = (calendar: unknown, over: Record<string, unknown> = {}) => {
    const posted: any[] = [];
    const http: GitHubHttp = {
      get: async () => ({ data: {} }),
      post: async (_u, body) => {
        posted.push(body);
        return {
          data: {
            data: {
              user: {
                contributionsCollection: {
                  totalCommitContributions: 10,
                  totalPullRequestContributions: 2,
                  totalPullRequestReviewContributions: 1,
                  totalIssueContributions: 0,
                  contributionCalendar: calendar,
                  ...over,
                },
              },
            },
          },
        };
      },
    };
    return { http, posted };
  };
  const wk = (...c: [string, number][]) => ({
    contributionDays: c.map(([date, contributionCount]) => ({ date, contributionCount })),
  });

  it("requests per-day data and maps days, activeDays and longestStreak", async () => {
    const { http, posted } = gql({
      totalContributions: 12,
      weeks: [
        wk(["2026-11-01", 1], ["2026-11-02", 3], ["2026-11-03", 0], ["2026-11-04", 2]),
        wk(["2026-11-05", 1], ["2026-11-06", 1], ["2026-11-07", 4]),
      ],
    });
    const c = await fetchContributions("octocat", http, true, NOW);
    expect(posted[0].query).toMatch(/contributionDays\{\s*date contributionCount/);
    expect(c?.days).toHaveLength(7);
    expect(c?.days?.[0]).toEqual({ date: "2026-11-01", count: 1 });
    expect(c?.activeDays).toBe(6);
    expect(c?.longestStreak).toBe(4); // Nov 4-7, crossing a week boundary
    expect(c?.totalContributions).toBe(12);
    expect(c?.totalCommits).toBe(10);
  });
  it("empty calendar: no days, zero streak, no crash", async () => {
    const { http } = gql({ totalContributions: 0, weeks: [] });
    const c = await fetchContributions("octocat", http, true, NOW);
    expect(c?.days).toEqual([]);
    expect(c?.activeDays).toBe(0);
    expect(c?.longestStreak).toBe(0);
    const { http: h2 } = gql(undefined);
    expect((await fetchContributions("octocat", h2, true, NOW))?.days).toEqual([]);
  });
  it("missing token path is unchanged: null and no request", async () => {
    const { http, posted } = gql({ totalContributions: 0, weeks: [] });
    expect(await fetchContributions("octocat", http, false, NOW)).toBeNull();
    expect(posted).toHaveLength(0);
  });
  it("longestStreak: gaps break runs, unsorted input and bad dates are tolerated", () => {
    const d = (date: string, count: number) => ({ date, count });
    expect(longestStreak([])).toBe(0);
    expect(
      longestStreak([d("2026-01-03", 1), d("2026-01-01", 1), d("2026-01-02", 1), d("2026-01-05", 9)]),
    ).toBe(3);
    expect(longestStreak([d("2026-01-01", 1), d("2026-01-03", 1)])).toBe(1); // missing day is not a streak
    expect(longestStreak([d("2026-01-01", 0), d("2026-01-02", 0)])).toBe(0);
    expect(longestStreak([d("not-a-date", 1), d("2026-01-01", 1)])).toBe(1);
    expect(longestStreak([d("2026-12-31", 1), d("2027-01-01", 1)])).toBe(2); // year boundary
  });
});
