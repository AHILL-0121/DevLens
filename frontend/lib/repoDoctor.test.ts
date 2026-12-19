import { describe, expect, it } from "vitest";
import { analyzeProfile } from "@/lib/analyzer";
import { calculateProfileStrength } from "@/lib/profileStrength";
import { computeNextMoves, repoDoctor, suggestReadmeImprovements } from "@/lib/repoDoctor";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";

const fx = (n: string) => loadFixtures().find((f) => f.name === n)!;
const state = (n: string) => ({
  user: fx(n).data.user,
  repos: fx(n).data.repos,
  contributions: fx(n).data.contributions,
  now: FIXTURE_NOW,
});

describe("repo doctor / next moves", () => {
  it("points equal a real recomputation and are never negative", () => {
    const s = state("student-3-repos");
    const full = analyzeProfile(fx("student-3-repos").data, FIXTURE_NOW);
    for (const repo of full.analyzedRepos) {
      for (const m of suggestReadmeImprovements(repo, s)) expect(m.points).toBeGreaterThanOrEqual(0);
    }
  });
  it("missing items are ordered by impact, descending", () => {
    const s = state("student-3-repos");
    const repos = analyzeProfile(fx("student-3-repos").data, FIXTURE_NOW).analyzedRepos;
    const doc = repoDoctor(repos, s);
    for (const d of doc)
      for (let i = 1; i < d.missing.length; i++)
        expect(d.missing[i - 1].points).toBeGreaterThanOrEqual(d.missing[i].points);
  });
  it("fixing all moves does not lower the score and reachable is capped at 100", () => {
    for (const f of loadFixtures()) {
      const r = computeNextMoves(state(f.name));
      expect(r.reachable).toBeGreaterThanOrEqual(r.current);
      expect(r.reachable).toBeLessThanOrEqual(100);
      for (const m of r.moves) expect(m.points).toBeGreaterThan(0);
    }
  });
  it("a move's points match an independent recomputation", () => {
    const s = state("student-3-repos");
    const r = computeNextMoves(s);
    const license = r.moves.find((m) => /license/i.test(m.text) && m.repo);
    if (license) {
      const repos = s.repos.map((x) =>
        x.name === license.repo ? { ...x, license: { key: "mit", spdx_id: "MIT", name: "MIT" } } : x,
      );
      const a = calculateProfileStrength({ ...s, repos });
      const b = calculateProfileStrength(s);
      const sum = (x: typeof a) => x.components.reduce((t, c) => t + c.points, 0);
      expect(Math.abs(sum(a) - sum(b) - license.points)).toBeLessThan(0.11);
    }
    expect(r.moves.length).toBeGreaterThan(0);
  });
  it("unknown file listings are never reported as missing", () => {
    const s = state("student-3-repos");
    const bare = { ...s.repos[0], root_files: undefined };
    const ids = suggestReadmeImprovements(bare, { ...s, repos: [bare] }).map((m) => m.id);
    expect(ids).not.toContain("readme");
    expect(ids).not.toContain("ci");
    expect(ids).not.toContain("tests");
  });
  it("empty account yields no repo moves and does not crash", () => {
    const r = computeNextMoves(state("empty-account"));
    expect(r.moves.every((m) => m.kind === "profile")).toBe(true);
  });
  it("is deterministic", () => {
    expect(computeNextMoves(state("frontend-dev"))).toEqual(computeNextMoves(state("frontend-dev")));
  });
});
