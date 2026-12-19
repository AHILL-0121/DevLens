import { describe, expect, it } from "vitest";
import { analyzeProfile } from "@/lib/analyzer";
import { buildFactSheet } from "@/lib/facts";
import { generateTemplateInsights, type Fact } from "@/lib/insights";
import { toLlmFacts } from "@/lib/analysisService";
import { rankRoles } from "@/lib/roleMatcher";
import { estimateSeniority } from "@/lib/seniority";
import { verifyBullets } from "@/lib/verifier";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";

function templateFor(name: string) {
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
  const sheet = buildFactSheet({
    user: fx.data.user,
    analysis: full.analysis,
    skillModel: full.skillModel,
    roles: rankRoles(full.skillModel),
    strength: full.strength,
    repos: full.analyzedRepos,
    seniority,
  });
  const facts = toLlmFacts(sheet);
  return { facts, sheet, t: generateTemplateInsights(facts, fx.data.user.login) };
}

const TRIVIA =
  /joined in|public repositor|follower|were analyzed after excluding|profile strength is|match for/i;

describe("template insights quality (all fixtures)", () => {
  for (const fx of loadFixtures()) {
    it(`${fx.name}: bullets are grounded, verifier-clean and free of profile trivia`, () => {
      const { facts, t } = templateFor(fx.name);
      const v = verifyBullets(
        [...t.resumeBullets, t.about, t.linkedinHeadline].filter((c) => c.text),
        facts,
      );
      for (const x of v) expect(x.ok, `${x.claim.text} :: ${x.reasons.join(";")}`).toBe(true);
      for (const b of t.resumeBullets) {
        expect(b.text).not.toMatch(TRIVIA);
        const kinds = b.cites.map((id) => facts.find((f) => f.id === id)!.kind);
        expect(kinds.every((k) => ["repo", "skill", "language", "activity"].includes(k))).toBe(true);
      }
      expect(t.resumeBullets.length).toBeLessThanOrEqual(5);
    });
  }

  it("a real profile gets named repos, skills and languages instead of trivia", () => {
    const { t } = templateFor("prolific-maintainer");
    const text = t.resumeBullets.map((b) => b.text).join("\n");
    expect(text).toMatch(/Maintains \S+ .*which has \d[\d,]* stars/);
    expect(text).toMatch(/Demonstrates \w/);
    expect(t.resumeBullets.length).toBeGreaterThanOrEqual(3);
    expect(t.linkedinHeadline.text).toMatch(/^Developer/);
  });
  it("aggregate star totals (url source) are not phrased as a maintained repo; large numbers are grouped", () => {
    const facts: Fact[] = [
      {
        id: "F1",
        kind: "repo",
        text: "Original repositories have 165986 stars in total.",
        values: { stars: 165986 },
        source: "https://github.com/x",
      },
      {
        id: "F2",
        kind: "repo",
        text: "Repository type-fest (TypeScript) has 17582 stars.",
        values: { stars: 17582, language: "TypeScript" },
        source: "type-fest",
      },
    ];
    const t = generateTemplateInsights(facts, "x").resumeBullets.map((b) => b.text);
    expect(t).toContain("Maintains type-fest (TypeScript), which has 17,582 stars.");
    expect(t.join(" ")).not.toMatch(/https|Maintains https/);
    expect(t).toContain("Original repositories have 165,986 stars in total.");
  });
  it("empty account produces no bullets rather than trivia", () => {
    expect(templateFor("empty-account").t.resumeBullets).toEqual([]);
  });
  it("seniority fact is present, kind strength, and hedged", () => {
    const { sheet } = templateFor("frontend-dev");
    const f = sheet.facts.find((x) => x.values.seniorityRange);
    expect(f?.kind).toBe("strength");
    expect(f?.text).toMatch(/not a verdict/);
  });
});
