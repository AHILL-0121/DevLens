import { describe, expect, it } from "vitest";
import { badgeMarkdown, reportToMarkdown } from "./markdownExport";
import type { ReportViewModel } from "./viewModel";

const base: ReportViewModel = {
  login: "octocat",
  profileUrl: "https://github.com/octocat",
  insightMode: "template",
  summary: "s",
};

describe("reportToMarkdown", () => {
  it("renders a minimal report without empty sections", () => {
    const md = reportToMarkdown(base);
    expect(md).toContain("# octocat (@octocat)");
    expect(md).not.toContain("## Repositories");
    expect(md).toContain("not an AI model");
  });
  it("renders strength table, seniority hedge, moves with points", () => {
    const md = reportToMarkdown({
      ...base,
      name: "Octo Cat",
      strength: { total: 62, max: 100, components: [{ name: "Craft | tests", points: 10, max: 20 }] },
      seniority: { range: "mid to senior", reasons: ["5 years of commits"], confidence: 0.55 },
      moves: [{ text: "Add tests to api", points: 4 }],
      bullets: [{ text: "Built x", cites: [{ label: "repo-a", url: "https://github.com/octocat/repo-a" }] }],
      insightMode: "llm",
      model: "openai/gpt-oss-120b",
    });
    expect(md).toContain("## Profile strength: 62/100");
    expect(md).toContain("Craft \\| tests");
    expect(md).toContain("Confidence: 55%");
    expect(md).toContain("- Add tests to api (+4)");
    expect(md).toContain("[repo-a](https://github.com/octocat/repo-a)");
    expect(md).toContain("openai/gpt-oss-120b");
  });
});

describe("badgeMarkdown", () => {
  it("builds image-link markdown and trims trailing slashes", () => {
    expect(badgeMarkdown("octocat", "https://x.dev/")).toBe(
      "[![DevLens profile strength](https://x.dev/api/badge/octocat)](https://x.dev/u/octocat)",
    );
  });
});
