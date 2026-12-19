import { describe, expect, it } from "vitest";
import { calculateProfileStrength, RUBRIC_VERSION } from "@/lib/profileStrength";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";
import type { GitHubRepo } from "@/types/profile";

const fixtures = loadFixtures();
const score = (repos: GitHubRepo[], user: any, c: any = null) =>
  calculateProfileStrength({ user, repos, contributions: c, now: FIXTURE_NOW });

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}
const emptyRepo = (i: number): GitHubRepo => ({
  id: 9000 + i,
  name: `empty-${i}`,
  full_name: `x/empty-${i}`,
  description: "A perfectly described empty repository",
  html_url: "",
  language: null,
  stargazers_count: 500,
  forks_count: 50,
  updated_at: "2026-11-30T00:00:00Z",
  pushed_at: "2026-11-30T00:00:00Z",
  created_at: "2020-01-01T00:00:00Z",
  topics: ["react", "a", "b"],
  size: 0,
  license: { key: "mit", spdx_id: "MIT" },
  homepage: "https://x.dev",
});
const forkRepo = (i: number): GitHubRepo => ({
  ...emptyRepo(i),
  name: `fork-${i}`,
  size: 5000,
  fork: true,
  language: "Python",
  languages: { Python: 900000 },
});

describe("profile strength rubric v1", () => {
  it("exports the rubric version and component maxima 25/30/20/15/10", () => {
    expect(RUBRIC_VERSION).toBe("1");
    const r = score(fixtures[0].data.repos, fixtures[0].data.user);
    expect(r.rubricVersion).toBe("1");
    expect(r.components.map((c) => [c.id, c.max])).toEqual([
      ["consistency", 25],
      ["repoQuality", 30],
      ["collaboration", 20],
      ["impact", 15],
      ["presentation", 10],
    ]);
    expect(r.explanations.length).toBe(r.components.flatMap((c) => c.signals).length);
    r.explanations.forEach((e) => expect(e.length).toBeGreaterThan(5));
  });

  for (const fx of fixtures) {
    describe(fx.name, () => {
      const base = score(fx.data.repos, fx.data.user, fx.data.contributions);
      it("is bounded 0..100 and components are bounded by max", () => {
        expect(base.total).toBeGreaterThanOrEqual(0);
        expect(base.total).toBeLessThanOrEqual(100);
        base.components.forEach((c) => {
          expect(c.points).toBeGreaterThanOrEqual(0);
          expect(c.points).toBeLessThanOrEqual(c.max);
        });
      });
      it("is idempotent / deterministic and does not mutate input", () => {
        const copy = JSON.stringify(fx.data.repos);
        expect(score(fx.data.repos, fx.data.user, fx.data.contributions)).toEqual(base);
        expect(JSON.stringify(fx.data.repos)).toBe(copy);
      });
      it("adding empty repos or forks never raises the score", () => {
        const rnd = seeded(fx.name.length * 7919);
        for (let t = 0; t < 5; t++) {
          const extra: GitHubRepo[] = [];
          const n = 1 + Math.floor(rnd() * 25);
          for (let i = 0; i < n; i++) extra.push(rnd() < 0.5 ? emptyRepo(i) : forkRepo(i));
          const after = score([...fx.data.repos, ...extra], fx.data.user, fx.data.contributions);
          expect(after.total).toBeLessThanOrEqual(base.total);
          expect(after.total).toBe(base.total);
        }
      });
    });
  }

  it("adding a genuinely good repo never lowers the score", () => {
    const fx = fixtures.find((f) => f.name === "student-3-repos")!;
    const good: GitHubRepo = {
      ...emptyRepo(1),
      name: "good",
      size: 900,
      language: "Python",
      languages: { Python: 900000 },
      root_files: ["README.md", "tests/", ".github/workflows/ci.yml"],
    };
    const before = score(fx.data.repos, fx.data.user);
    const after = score([...fx.data.repos, good], fx.data.user);
    expect(after.total).toBeGreaterThanOrEqual(before.total);
  });

  it("is gameproof against the old 20-empty-repos trick", () => {
    const user = {
      login: "x",
      name: null,
      bio: null,
      public_repos: 20,
      followers: 0,
      following: 0,
      created_at: "2026-01-01T00:00:00Z",
      avatar_url: "",
    };
    const repos = Array.from({ length: 20 }, (_, i) => emptyRepo(i));
    expect(score(repos, user).total).toBe(0);
  });

  it("marks unavailable signals when there is no token and scores them 0", () => {
    const fx = fixtures.find((f) => f.name === "student-3-repos")!;
    const r = score(fx.data.repos, fx.data.user, null);
    expect(r.unavailable).toEqual(
      expect.arrayContaining(["Pull requests (12 mo)", "Code reviews (12 mo)", "Active days (12 mo)"]),
    );
    expect(r.coverage).toBeLessThan(1);
    const withToken = score(fx.data.repos, fx.data.user, {
      from: "",
      to: "",
      totalCommits: 100,
      totalPullRequests: 30,
      totalReviews: 20,
      totalIssues: 1,
      totalContributions: 150,
      activeDays: 150,
    });
    expect(withToken.total).toBeGreaterThan(r.total);
  });

  it("calibration: scores spread out rather than clustering at 40-60", () => {
    const totals = fixtures.map((f) => score(f.data.repos, f.data.user, f.data.contributions).total);
    const mid = totals.filter((t) => t >= 40 && t <= 60).length;
    expect(mid / totals.length).toBeLessThan(0.5);
  });
});
