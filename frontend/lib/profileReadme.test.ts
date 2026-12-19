import { describe, expect, it } from "vitest";
import { analyzeProfile } from "@/lib/analyzer";
import { suggestPinnedRepos, suggestProfileReadme } from "@/lib/profileReadme";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";
import type { GitHubRepo, SkillModel } from "@/types/profile";

const emptyModel: SkillModel = { skills: [], repoSkills: {}, repoCount: 0, sourcesUsed: [] };
const NOW = new Date("2026-12-01T00:00:00Z");
let id = 1;
const repo = (over: Partial<GitHubRepo> = {}): GitHubRepo => ({
  id: id++,
  name: `repo${id}`,
  full_name: `me/repo${id}`,
  description: "A useful project that does something",
  html_url: `https://github.com/me/repo${id}`,
  language: "TypeScript",
  stargazers_count: 0,
  forks_count: 0,
  updated_at: "2026-11-20T00:00:00Z",
  pushed_at: "2026-11-20T00:00:00Z",
  created_at: "2025-01-01T00:00:00Z",
  topics: [],
  size: 100,
  fork: false,
  archived: false,
  ...over,
});

describe("suggestProfileReadme", () => {
  it("exists=false when no <login> repo; first step is to create it", () => {
    const r = suggestProfileReadme({ login: "octocat", repos: [repo()], skillModel: emptyModel });
    expect(r.repoName).toBe("octocat");
    expect(r.exists).toBe(false);
    expect(r.suggestions[0]).toMatch(/Create a public repository named "octocat"/);
  });
  it("matches the repo name case-insensitively, including forks", () => {
    const a = suggestProfileReadme({
      login: "OctoCat",
      repos: [repo({ name: "octocat" })],
      skillModel: emptyModel,
    });
    expect(a.exists).toBe(true);
    expect(a.suggestions[0]).toMatch(/exists/);
    const b = suggestProfileReadme({
      login: "octocat",
      repos: [repo({ name: "OCTOCAT", fork: true })],
      skillModel: emptyModel,
    });
    expect(b.exists).toBe(true);
  });
  it("does not treat <login>.github.io or a prefix as the profile repo", () => {
    const r = suggestProfileReadme({
      login: "octocat",
      repos: [repo({ name: "octocat.github.io" }), repo({ name: "octocat-tools" })],
      skillModel: emptyModel,
    });
    expect(r.exists).toBe(false);
  });
  it("exists=null when the list was truncated and the repo was not seen", () => {
    const r = suggestProfileReadme({
      login: "octocat",
      repos: [repo()],
      skillModel: emptyModel,
      truncated: true,
    });
    expect(r.exists).toBeNull();
    expect(r.suggestions[0]).toMatch(/could not confirm/);
    expect(
      suggestProfileReadme({
        login: "octocat",
        repos: [repo({ name: "octocat" })],
        skillModel: emptyModel,
        truncated: true,
      }).exists,
    ).toBe(true);
  });
  it("invalid or empty login never throws and never claims existence", () => {
    for (const login of ["", "   ", "a/b", "../x", "-bad", "x".repeat(60)]) {
      const r = suggestProfileReadme({ login, repos: [repo({ name: "x" })], skillModel: emptyModel });
      expect(r.exists).toBeNull();
      expect(r.suggestions.length).toBeGreaterThan(0);
      expect(r.suggestions.join(" ")).not.toContain("../");
    }
  });
  it("empty repo list: still returns ordered generic steps without invented skills or repos", () => {
    const r = suggestProfileReadme({ login: "newbie", repos: [], skillModel: emptyModel });
    expect(r.exists).toBe(false);
    expect(r.suggestions.join(" ")).toMatch(/none had enough evidence/);
    expect(r.suggestions.join(" ")).toMatch(/as soon as you have an original/);
  });
  it("names only skills and repos from the data (real fixture)", () => {
    const fx = loadFixtures().find((f) => f.name === "frontend-dev")!;
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const r = suggestProfileReadme({
      login: fx.data.user.login,
      repos: fx.data.repos,
      skillModel: full.skillModel,
      strength: full.strength,
      now: FIXTURE_NOW,
    });
    const text = r.suggestions.join("\n");
    const skills = /technologies your repositories actually show: (.+?)\./.exec(text)![1];
    const names = new Set(full.skillModel.skills.map((s) => s.name));
    for (const s of skills.split(/, | and /)) expect(names.has(s), s).toBe(true);
    const projects = /featuring (.+?), each/.exec(text)![1];
    const repoNames = new Set(fx.data.repos.map((x) => x.name));
    for (const n of projects.split(/, | and /)) expect(repoNames.has(n), n).toBe(true);
  });
});

describe("suggestPinnedRepos", () => {
  it("returns at most 6, with a reason built from real numbers", () => {
    const repos = Array.from({ length: 12 }, (_, i) => repo({ name: `p${i}`, stargazers_count: i * 10 }));
    const p = suggestPinnedRepos(repos, { now: NOW });
    expect(p).toHaveLength(6);
    expect(p[0].name).toBe("p11");
    expect(p[0].reason).toMatch(/quality \d+\/100, 110 stars, pushed in the last 30 days/);
    expect(p[0].url).toMatch(/^https:\/\/github.com\//);
  });
  it("excludes forks, archived, empty, templates and the profile repo itself", () => {
    const repos = [
      repo({ name: "fork", fork: true, stargazers_count: 999 }),
      repo({ name: "old", archived: true, stargazers_count: 999 }),
      repo({ name: "empty", size: 0, stargazers_count: 999 }),
      repo({ name: "tpl", is_template: true, stargazers_count: 999 }),
      repo({ name: "me", stargazers_count: 999 }),
      repo({ name: "good" }),
    ];
    expect(suggestPinnedRepos(repos, { login: "ME", now: NOW }).map((x) => x.name)).toEqual(["good"]);
  });
  it("prefers language diversity over a pile of near-equal repos in one language", () => {
    const repos = [
      ...Array.from({ length: 4 }, (_, i) => repo({ name: `ts${i}`, stargazers_count: 20 })),
      repo({ name: "py", language: "Python", stargazers_count: 18 }),
    ];
    const names = suggestPinnedRepos(repos, { now: NOW }).map((x) => x.name);
    expect(names.indexOf("py")).toBeLessThan(3);
    expect(suggestPinnedRepos(repos, { now: NOW }).find((x) => x.name === "py")!.reason).toMatch(
      /adds Python/,
    );
  });
  it("is deterministic, handles zero/odd input, and tolerates missing dates and languages", () => {
    expect(suggestPinnedRepos([], { now: NOW })).toEqual([]);
    const odd = repo({ name: "odd", language: null, pushed_at: null, updated_at: "garbage" });
    const a = suggestPinnedRepos([odd, repo({ name: "x" })], { now: NOW });
    const b = suggestPinnedRepos([repo({ name: "x" }), odd], { now: NOW });
    expect(a.map((p) => p.name).sort()).toEqual(["odd", "x"]);
    expect(a.find((p) => p.name === "odd")!.reason).toMatch(/no push date/);
    expect(a.map((p) => p.name)).toEqual(b.map((p) => p.name));
  });
  it("skips repos whose name contains unexpected characters", () => {
    expect(suggestPinnedRepos([repo({ name: "bad name`" })], { now: NOW })).toEqual([]);
  });
  it("singular star wording and older push date", () => {
    const p = suggestPinnedRepos(
      [repo({ name: "one", stargazers_count: 1, pushed_at: "2025-06-15T00:00:00Z" })],
      { now: NOW },
    );
    expect(p[0].reason).toMatch(/1 star,/);
    expect(p[0].reason).toMatch(/last pushed 2025-06-15/);
  });
});
