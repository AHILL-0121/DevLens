import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { analyzeProfile } from "@/lib/analyzer";
import { buildFactSheet } from "@/lib/facts";
import { rankRoles } from "@/lib/roleMatcher";
import { estimateSeniority } from "@/lib/seniority";
import { FIXTURE_NOW, loadFixtures } from "@/evals/helpers";

vi.mock("@/lib/analysisService", async (orig) => {
  const real = await orig<typeof import("@/lib/analysisService")>();
  return {
    ...real,
    runAnalysis: async () => {
      const fx = loadFixtures().find((f) => f.name === "prolific-maintainer")!;
      if (fx.data.contributions)
        fx.data.contributions = {
          ...fx.data.contributions,
          longestStreak: 2,
          days: [
            { date: "2026-11-01", count: 1 },
            { date: "2026-11-02", count: 2 },
            { date: "2026-11-03", count: 0 },
          ],
        };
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
      return {
        data: { ...fx.data, notes: [], fetchedRepoCount: fx.data.repos.length },
        full,
        sheet,
        seniority,
        generatedAt: FIXTURE_NOW.toISOString(),
      };
    },
  };
});
import { POST } from "./route";

describe("POST /api/analyze response contract", () => {
  it("returns the additive fields with the documented shapes", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/analyze", {
        method: "POST",
        body: JSON.stringify({ username: "octocat" }),
        headers: { "x-forwarded-for": "7.7.7.7" },
      }),
    );
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.seniority).toMatchObject({
      range: expect.any(String),
      reasons: expect.any(Array),
      confidence: expect.stringMatching(/^(low|medium)$/),
    });
    expect(Array.isArray(b.repoDoctor)).toBe(true);
    expect(b.repoDoctor.length).toBe(b.repos.length);
    for (const d of b.repoDoctor) {
      expect(typeof d.expectedPointsAll).toBe("number");
      for (let i = 1; i < d.missing.length; i++)
        expect(d.missing[i - 1].points).toBeGreaterThanOrEqual(d.missing[i].points);
    }
    expect(Array.isArray(b.nextMoves)).toBe(true);
    for (const m of b.nextMoves)
      expect(m).toMatchObject({ text: expect.any(String), points: expect.any(Number) });
    expect(b.reachable).toBeGreaterThanOrEqual(b.profileStrength.total);
    expect(b.reachable).toBeLessThanOrEqual(100);
    expect(b.insights.mode).toBe("template");
    expect(b.insights.bullets.length).toBeGreaterThan(0);
    for (const x of b.insights.bullets) expect(x.source).toMatch(/^(llm|template)$/);
    expect(b.insights.toppedUp).toBe(0);
    expect(b.contributions.days).toHaveLength(3);
    expect(b.contributions.longestStreak).toBe(2);
    expect(b.analysis.contributions.days).toBeUndefined();
    expect(b.profileReadme).toMatchObject({
      repoName: expect.any(String),
      suggestions: expect.any(Array),
    });
    expect([true, false, null]).toContain(b.profileReadme.exists);
    expect(b.profileReadme.suggestions.length).toBeGreaterThan(2);
    expect(b.pinnedSuggestions.length).toBeLessThanOrEqual(6);
    for (const p of b.pinnedSuggestions)
      expect(p).toMatchObject({
        name: expect.any(String),
        url: expect.any(String),
        reason: expect.any(String),
      });
    expect(b.facts.some((f: { text: string }) => /not a verdict/.test(f.text))).toBe(true);
  });
  it("rejects bad usernames", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/analyze", {
        method: "POST",
        body: JSON.stringify({ username: "../x" }),
        headers: { "x-forwarded-for": "7.7.7.8" },
      }),
    );
    expect(res.status).toBe(400);
  });
});
