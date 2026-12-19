import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const record = vi.fn(async () => ({ recorded: true }));
vi.mock("@/lib/history", () => ({ recordSnapshotFromAnalysis: record }));
vi.mock("@/lib/roleMatcher", () => ({ rankRoles: () => [{ role: "backend", score: 50 }] }));
vi.mock("@/lib/analysisService", () => ({
  toLlmFacts: () => [],
  runAnalysis: async () => ({
    generatedAt: "2026-12-19T00:00:00Z",
    data: { user: { login: "OctoCat" } },
    sheet: { facts: [{ id: "F1", text: "fact" }] },
    full: {
      analysis: { languageDistribution: { TypeScript: 70, Go: 30 } },
      skillModel: {
        skills: [{ id: "typescript", name: "TypeScript", kind: "direct", proficiency: 3, confidence: 0.8 }],
      },
      strength: {
        rubricVersion: "v1",
        total: 61,
        label: "Strong",
        components: [{ id: "impact", points: 10, max: 15 }],
        unavailable: [],
      },
    },
  }),
}));
vi.mock("@/lib/insights", () => ({
  generateInsights: async () => ({
    mode: "template",
    model: "template",
    promptVersion: "insights.v3",
    droppedClaims: 0,
    resumeBullets: [{ text: "b", cites: ["F1"] }],
    linkedinHeadline: { text: "h", cites: ["F1"] },
    about: { text: "a", cites: ["F1"] },
    roadmap: [],
  }),
}));

describe("generateReportServerSide", () => {
  it("builds the snapshot on the server and records history", async () => {
    const { generateReportServerSide } = await import("./reports");
    const r = await generateReportServerSide("octocat", { userId: "u1" });
    expect(r.githubUsername).toBe("OctoCat");
    expect(r.atsScore).toBe(61);
    expect(r.atsGrade).toBe("Strong");
    expect(r.rubricVersion).toBe("v1");
    expect(r.promptVersion).toBe("insights.v3");
    expect(r.model).toBeUndefined(); // template mode: no model claimed
    expect(r.reportData).toHaveProperty("profileStrength");
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ username: "octocat", userId: "u1" }));
  });
});
