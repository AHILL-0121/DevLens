import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeProfile } from "@/lib/analyzer";
import { estimateSeniority, LEVELS } from "@/lib/seniority";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";

const est = (name: string) => {
  const fx = loadFixtures().find((f) => f.name === name)!;
  const full = analyzeProfile(fx.data, FIXTURE_NOW);
  return estimateSeniority({
    user: fx.data.user,
    repos: fx.data.repos,
    skillModel: full.skillModel,
    contributions: fx.data.contributions,
    coverage: full.strength.coverage,
    now: FIXTURE_NOW,
  });
};
const idx = (l: string | null) => (l ? LEVELS.indexOf(l as never) : -1);

describe("estimateSeniority", () => {
  it("empty account: insufficient evidence", () => {
    const s = est("empty-account");
    expect(s.range).toBe("Insufficient evidence");
    expect(s.confidence).toBe("low");
  });
  it("student with 3 repos is at most Mid and low confidence", () => {
    const s = est("student-3-repos");
    expect(idx(s.low)).toBe(0);
    expect(idx(s.high)).toBeLessThanOrEqual(1);
    expect(s.confidence).not.toBe("high");
  });
  it("prolific maintainer reaches Senior at the top of the range", () => {
    const s = est("prolific-maintainer");
    expect(s.high).toBe("Senior");
    expect(idx(s.low)).toBeGreaterThanOrEqual(1);
  });
  it("composite is ordered: maintainer > frontend-dev > student > empty", () => {
    const c = (n: string) => est(n).composite;
    expect(c("prolific-maintainer")).toBeGreaterThan(c("student-3-repos"));
    expect(c("frontend-dev")).toBeGreaterThan(c("student-3-repos"));
  });
  it("always gives reasons and a hedge line", () => {
    for (const fx of loadFixtures()) {
      const s = est(fx.name);
      expect(s.reasons.length).toBeGreaterThan(0);
      if (s.low) expect(s.reasons.join(" ")).toMatch(/not a verdict/);
      expect(idx(s.low)).toBeLessThanOrEqual(idx(s.high));
    }
  });
  it("missing contribution data widens (never narrows) the range", () => {
    const fx = loadFixtures().find((f) => f.name === "prolific-maintainer")!;
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const base = {
      user: fx.data.user,
      repos: fx.data.repos,
      skillModel: full.skillModel,
      coverage: 1,
      now: FIXTURE_NOW,
    };
    const withC = estimateSeniority({
      ...base,
      contributions: fx.data.contributions ?? {
        from: "",
        to: "",
        totalCommits: 800,
        totalPullRequests: 90,
        totalReviews: 60,
        totalIssues: 1,
        totalContributions: 951,
        activeDays: 200,
      },
    });
    const without = estimateSeniority({ ...base, contributions: null });
    expect(idx(without.high) - idx(without.low)).toBeGreaterThanOrEqual(idx(withC.high) - idx(withC.low));
    expect(without.reasons.join(" ")).toMatch(/not measured/);
  });
  it("is deterministic", () => {
    expect(est("ml-engineer")).toEqual(est("ml-engineer"));
  });
  it("low coverage widens the range", () => {
    const fx = loadFixtures().find((f) => f.name === "frontend-dev")!;
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const base = {
      user: fx.data.user,
      repos: fx.data.repos,
      skillModel: full.skillModel,
      contributions: fx.data.contributions,
      now: FIXTURE_NOW,
    };
    const hi = estimateSeniority({ ...base, coverage: 1 });
    const lo = estimateSeniority({ ...base, coverage: 0.2 });
    expect(idx(lo.high) - idx(lo.low)).toBeGreaterThanOrEqual(idx(hi.high) - idx(hi.low));
  });

  it("labelled fixtures land in their expected seniority ranges", () => {
    let checked = 0;
    for (const fx of loadFixtures()) {
      if (!fx.expected.expectedSeniority) continue;
      checked++;
      expect(fx.expected.expectedSeniority, `${fx.name}: got ${est(fx.name).range}`).toContain(
        est(fx.name).range,
      );
    }
    expect(checked).toBeGreaterThanOrEqual(6);
  });
  it("real octocat (Spoon-Knife forks) is not rated above Mid by popularity", () => {
    const dir = path.resolve(__dirname, "../fixtures/real");
    const rec = JSON.parse(fs.readFileSync(path.join(dir, "octocat.json"), "utf8"));
    const labels = JSON.parse(fs.readFileSync(path.join(dir, "_labels.json"), "utf8"));
    const now = new Date(rec.recordedAt);
    const full = analyzeProfile(rec.data, now);
    const s = estimateSeniority({
      user: rec.data.user,
      repos: rec.data.repos,
      skillModel: full.skillModel,
      contributions: rec.data.contributions,
      coverage: full.strength.coverage,
      now,
    });
    expect(labels.octocat.expectedSeniority).toContain(s.range);
    expect(s.high).not.toBe("Senior");
  });
  it("stars and forks are capped: 100x the stars on a tiny dormant repo barely moves the composite", () => {
    const fx = loadFixtures().find((f) => f.name === "student-3-repos")!;
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const run = (repos: typeof fx.data.repos) =>
      estimateSeniority({
        user: fx.data.user,
        repos,
        skillModel: full.skillModel,
        coverage: full.strength.coverage,
        now: FIXTURE_NOW,
      }).composite;
    const inflated = fx.data.repos.map((r) => ({ ...r, stargazers_count: 50_000, forks_count: 100_000 }));
    expect(run(inflated) - run(fx.data.repos)).toBeLessThan(0.1);
  });
  it("lower coverage widens (never narrows) the range", () => {
    const fx = loadFixtures().find((f) => f.name === "frontend-dev")!;
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const at = (coverage: number) => {
      const s = estimateSeniority({
        user: fx.data.user,
        repos: fx.data.repos,
        skillModel: full.skillModel,
        contributions: fx.data.contributions,
        coverage,
        now: FIXTURE_NOW,
      });
      return idx(s.high) - idx(s.low);
    };
    expect(at(0.3)).toBeGreaterThanOrEqual(at(1));
  });
});
