import { describe, expect, it } from "vitest";
import {
  extractRequirementsRuleBased,
  matchProfileToRequirements,
  normalizeRequirements,
} from "@/lib/jdMatch";
import { buildSkillModel } from "@/lib/skillModel";
import { loadFixtures } from "@/evals/helpers";
import { FIXTURE_NOW } from "@/evals/helpers";

const JD = `Senior Backend Engineer

Requirements:
- 5+ years of experience with Python or Java
- Strong knowledge of PostgreSQL and Redis
- Experience with Docker and Kubernetes
- Build REST APIs with Django

Nice to have:
- Kafka
- Terraform
- Familiarity with GraphQL
`;

describe("extractRequirementsRuleBased", () => {
  const reqs = extractRequirementsRuleBased(JD);
  const by = Object.fromEntries(reqs.map((r) => [r.skill, r]));
  it("finds taxonomy skills and splits must/nice", () => {
    for (const id of ["python", "java", "postgresql", "redis", "docker", "kubernetes", "django"])
      expect(by[id]?.level, id).toBe("must");
    for (const id of ["kafka", "terraform", "graphql"]) expect(by[id]?.level, id).toBe("nice");
  });
  it("extracts years", () => {
    expect(by.python.years).toBe(5);
  });
  it("does not hallucinate ambiguous skills from prose", () => {
    const r = extractRequirementsRuleBased(
      "We go the extra mile. Rapid growth, next steps, a capital idea, in a forest.",
    );
    expect(r).toEqual([]);
  });
  it("detects Golang and Go in tech lists", () => {
    expect(extractRequirementsRuleBased("Experience with Golang").map((r) => r.skill)).toContain("go");
    expect(extractRequirementsRuleBased("Languages: Python, Go, Rust").map((r) => r.skill)).toEqual(
      expect.arrayContaining(["go", "python", "rust"]),
    );
  });
  it("normalizeRequirements drops unknown skills (LLM seam)", () => {
    expect(
      normalizeRequirements([
        { skill: "React", level: "must" },
        { skill: "made-up-tech" },
        { skill: "docker", level: "nice" },
      ]),
    ).toEqual([
      { skill: "react", level: "must" },
      { skill: "docker", level: "nice" },
    ]);
  });
});

describe("matchProfileToRequirements", () => {
  const fx = loadFixtures().find((f) => f.name === "non-english-bio")!;
  const model = buildSkillModel(fx.data.repos, { now: FIXTURE_NOW });
  const reqs = extractRequirementsRuleBased(JD);
  const res = matchProfileToRequirements(model, reqs, fx.data.repos);
  it("classifies have / adjacent / gap with a bounded code-computed score", () => {
    expect(res.have.map((r) => r.requirement.skill)).toEqual(
      expect.arrayContaining(["python", "django", "postgresql", "redis"]),
    );
    expect(res.gap.map((r) => r.requirement.skill)).toEqual(expect.arrayContaining(["kafka", "terraform"]));
    expect(res.score).toBeGreaterThan(0);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.have.length + res.adjacent.length + res.gap.length).toBe(reqs.length);
  });
  it("must-haves weigh more than nice-to-haves", () => {
    const mustOnly = matchProfileToRequirements(model, [{ skill: "kafka", level: "must" }]);
    const niceOnly = matchProfileToRequirements(model, [
      { skill: "python", level: "nice" },
      { skill: "kafka", level: "must" },
    ]);
    expect(niceOnly.score).toBeLessThan((100 * 1) / 4 + 1);
    expect(mustOnly.score).toBe(0);
  });
  it("suggests a closest repo for gaps", () => {
    const kafka = res.gap.find((g) => g.requirement.skill === "kafka");
    expect(kafka).toBeTruthy();
    expect(kafka!.closestRepo === null || typeof kafka!.closestRepo?.name === "string").toBe(true);
  });
  it("empty requirement list scores 0 without throwing", () => {
    expect(matchProfileToRequirements(model, []).score).toBe(0);
  });
  it("JD rank order: better-fitting fixture profile scores higher", () => {
    const score = (name: string) => {
      const f = loadFixtures().find((x) => x.name === name)!;
      return matchProfileToRequirements(buildSkillModel(f.data.repos, { now: FIXTURE_NOW }), reqs).score;
    };
    expect(score("non-english-bio")).toBeGreaterThan(score("frontend-dev"));
    expect(score("huge-account")).toBeGreaterThan(score("student-3-repos"));
  });
});
