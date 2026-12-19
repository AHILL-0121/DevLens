import { describe, expect, it } from "vitest";
import { generateRoleRecommendations, matchRoles, rankRoles, ROLES } from "@/lib/roleMatcher";
import { skillModelFromNames } from "@/lib/skillModel";

describe("C-01 / C-02 regression: JS-only developer", () => {
  const names = ["JavaScript", "React", "Node.js", "Next.js"];
  const roles = matchRoles(names);
  const allMatched = new Set(Object.values(roles).flatMap((r) => r.matched));
  it("does not match Java, C, C++, R, Vue.js, Express.js in any role", () => {
    for (const bad of ["Java", "C", "C++", "R", "Vue.js", "Express.js", "Go", "Python"]) {
      expect(allMatched.has(bad), bad).toBe(false);
    }
  });
  it("matches what they really know", () => {
    expect(Array.from(allMatched)).toEqual(
      expect.arrayContaining(["JavaScript", "React", "Node.js", "Next.js"]),
    );
  });
  it("ranks frontend first", () => {
    expect(rankRoles(skillModelFromNames(names))[0].roleId).toBe("frontend");
  });
  it("Vue and Express are at most adjacent, with capped credit", () => {
    const fe = roles.frontend;
    expect(fe.matched).not.toContain("Vue.js");
    const vue = fe.breakdown!.find((b) => b.skillIds.includes("vue") && b.skillIds.length === 1);
    if (vue) expect(vue.credit).toBeLessThanOrEqual(0.3);
  });
});

describe("roles as data", () => {
  it("has at least the six required roles with must and nice requirements", () => {
    const ids = ROLES.map((r) => r.id);
    for (const id of ["backend", "frontend", "data-ml", "devops", "security", "mobile"])
      expect(ids).toContain(id);
    ROLES.forEach((r) => {
      expect(r.must.length).toBeGreaterThan(0);
      expect(r.nice.length).toBeGreaterThan(0);
    });
  });
  it("scores stay within 0..100 and ordering is stable", () => {
    for (const names of [
      [],
      ["Python"],
      ["Python", "PyTorch", "pandas", "NumPy", "Jupyter Notebook", "scikit-learn"],
      ["Docker", "Kubernetes", "Terraform", "Go", "Linux", "Ansible"],
    ]) {
      const a = rankRoles(skillModelFromNames(names));
      const b = rankRoles(skillModelFromNames(names));
      expect(a.map((r) => r.roleId)).toEqual(b.map((r) => r.roleId));
      a.forEach((r) => {
        expect(r.score).toBeGreaterThanOrEqual(0);
        expect(r.score).toBeLessThanOrEqual(100);
      });
    }
  });
  it("more evidence never lowers a role score", () => {
    const base = ["Python", "Django"];
    const more = [...base, "PostgreSQL", "Docker", "Redis"];
    expect(matchRoles(more).backend.score).toBeGreaterThanOrEqual(matchRoles(base).backend.score);
  });
  it("empty profile flags insufficient evidence", () => {
    expect(matchRoles([]).backend.insufficientEvidence).toBe(true);
    expect(matchRoles([]).backend.score).toBe(0);
  });
  it("recommendations name real gaps, not stale substring checks (C-13)", () => {
    const recs = generateRoleRecommendations(matchRoles(["Python", "Django"]));
    expect(recs.bestMatchId).toBe("backend");
    expect(recs.recommendations.join(" ")).toMatch(/PostgreSQL|MySQL|MongoDB|SQL|Redis/);
  });
});
