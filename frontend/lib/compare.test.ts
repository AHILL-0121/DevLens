import { describe, expect, it } from "vitest";
import { analyzeProfile } from "@/lib/analyzer";
import { compareProfiles, describeDifferences, type CompareResult } from "@/lib/compare";
import { estimateSeniority } from "@/lib/seniority";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";

const side = (name: string) => {
  const fx = loadFixtures().find((f) => f.name === name)!;
  const full = analyzeProfile(fx.data, FIXTURE_NOW);
  const seniority = estimateSeniority({
    user: fx.data.user,
    repos: fx.data.repos,
    skillModel: full.skillModel,
    contributions: fx.data.contributions,
    coverage: full.strength.coverage,
    now: FIXTURE_NOW,
  });
  return { data: { user: fx.data.user }, full, seniority };
};

describe("compareProfiles", () => {
  const r = compareProfiles(side("frontend-dev"), side("ml-engineer"));
  it("partitions skills with no overlap between shared / onlyA / onlyB", () => {
    const sh = new Set(r.skills.shared.map((s) => s.id));
    for (const s of [...r.skills.onlyA, ...r.skills.onlyB]) expect(sh.has(s.id)).toBe(false);
    const a = new Set(r.skills.onlyA.map((s) => s.id));
    for (const s of r.skills.onlyB) expect(a.has(s.id)).toBe(false);
  });
  it("includes evidence for shared skills and distinct unique skills", () => {
    expect(r.skills.onlyA.length).toBeGreaterThan(0);
    expect(r.skills.onlyB.length).toBeGreaterThan(0);
    for (const s of r.skills.shared) expect(s.a.evidence.length + s.b.evidence.length).toBeGreaterThan(0);
  });
  it("ranks roles for each person and differs for a frontend vs ml profile", () => {
    expect(r.roles.a[0].roleId).not.toBe(r.roles.b[0].roleId);
    expect(r.roles.a.length).toBe(6);
    expect(r.differences.join(" ")).toMatch(/Best role fit differs/);
  });
  it("is antisymmetric: swapping sides swaps shared proficiencies", () => {
    const s = compareProfiles(side("ml-engineer"), side("frontend-dev"));
    expect(s.skills.shared.map((x) => x.id).sort()).toEqual(r.skills.shared.map((x) => x.id).sort());
    expect(s.skills.onlyA.map((x) => x.id)).toEqual(r.skills.onlyB.map((x) => x.id));
    expect(s.strength.a).toBe(r.strength.b);
  });
  it("comparing a profile with itself has no unique skills", () => {
    const x = compareProfiles(side("js-only-dev"), side("js-only-dev"));
    expect(x.skills.onlyA).toEqual([]);
    expect(x.skills.onlyB).toEqual([]);
    expect(x.differences[0]).toMatch(/close/);
  });
});

describe("describeDifferences", () => {
  const base = (): CompareResult => ({
    a: { login: "al", name: null, avatar: "", seniority: { range: "Mid", confidence: "medium" } },
    b: { login: "bo", name: null, avatar: "", seniority: { range: "Mid", confidence: "medium" } },
    stats: [
      { label: "Stars received", a: 500, b: 100 },
      { label: "Commits, 12 mo", a: null, b: 40 },
      { label: "Followers", a: 7, b: 3 },
    ],
    strength: {
      a: 70,
      b: 50,
      components: [
        { id: "impact", name: "Impact", max: 15, a: 12, b: 4 },
        { id: "x", name: "Presentation", max: 10, a: 5, b: 4 },
      ],
    },
    languages: { a: [{ name: "Go", pct: 90 }], b: [{ name: "Rust", pct: 80 }] },
    skills: {
      shared: [],
      onlyA: [
        { id: "go", name: "Go", category: "language", proficiency: 3, confidence: 1, repos: 3, evidence: [] },
      ],
      onlyB: [],
    },
    roles: {
      a: [{ roleId: "backend", role: "Backend", score: 80 }],
      b: [{ roleId: "devops", role: "DevOps", score: 60 }],
    },
    differences: [],
  });
  it("names the stronger side and the largest component gap", () => {
    const d = describeDifferences(base());
    expect(d[0]).toBe("al has the higher profile strength (70 vs 50).");
    expect(d.some((x) => /ahead on impact \(12 vs 4 of 15\)/.test(x))).toBe(true);
  });
  it("skips stats that are unmeasured for one side or trivially small", () => {
    const d = describeDifferences(base()).join("\n");
    expect(d).not.toMatch(/commits/i);
    expect(d).not.toMatch(/followers/i);
    expect(d).toMatch(/stars received \(500 vs 100\)/);
  });
  it("reports language, unique skills, role and seniority differences", () => {
    const b = base();
    b.b.seniority.range = "Junior";
    const d = describeDifferences(b).join("\n");
    expect(d).toMatch(/al writes mostly Go \(90%\), bo mostly Rust \(80%\)/);
    expect(d).toMatch(/Only al shows evidence for Go/);
    expect(d).toMatch(/Backend \(80\).*DevOps \(60\)/);
    expect(d).toMatch(/not a verdict/);
  });
  it("close scores are called close", () => {
    const b = base();
    b.strength.a = 52;
    expect(describeDifferences(b)[0]).toMatch(/close/);
  });
});
