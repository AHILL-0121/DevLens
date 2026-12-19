import { describe, expect, it } from "vitest";
import { isResumeWorthy, type FactSheet } from "@/lib/insights";

const facts: FactSheet = [
  { id: "F1", kind: "repo", text: "Repository queuekit (Go) has 902 stars.", values: { stars: 902 } },
  { id: "F2", kind: "strength", text: "Profile strength is 41 of 100.", values: { total: 41 } },
  { id: "F3", kind: "risk", text: "No pushes in the last 6 months.", values: {} },
  { id: "F4", kind: "language", text: "Go makes up 70% of the code by bytes.", values: { pct: 70 } },
];

describe("isResumeWorthy", () => {
  it("accepts bullets about the work that cite repo/language/skill/activity facts", () => {
    expect(
      isResumeWorthy({ text: "Maintains queuekit (Go), which has 902 stars.", cites: ["F1"] }, facts),
    ).toBe(true);
    expect(
      isResumeWorthy(
        { text: "Writes mostly Go: 70% of analyzed code by bytes.", cites: ["F4", "F2"] },
        facts,
      ),
    ).toBe(true);
  });
  it("rejects bullets that only cite strength/caveat facts", () => {
    expect(isResumeWorthy({ text: "Shows steady engineering output.", cites: ["F2"] }, facts)).toBe(false);
    expect(isResumeWorthy({ text: "Shows steady engineering output.", cites: ["F3"] }, facts)).toBe(false);
  });
  it("rejects bullets that describe the tool's own score even if they also cite a repo", () => {
    expect(
      isResumeWorthy({ text: "Profile strength rated 41/100 (Established).", cites: ["F1"] }, facts),
    ).toBe(false);
    expect(isResumeWorthy({ text: "Scored impact score of 15 for queuekit.", cites: ["F1"] }, facts)).toBe(
      false,
    );
  });
  it("rejects negative or advice-style lines", () => {
    expect(
      isResumeWorthy({ text: "No repository activity in the past six months.", cites: ["F1"] }, facts),
    ).toBe(false);
    expect(
      isResumeWorthy(
        { text: "Idle since 2024, highlighting an opportunity to refresh commits.", cites: ["F1"] },
        facts,
      ),
    ).toBe(false);
  });
  it("rejects unknown cite ids", () => {
    expect(isResumeWorthy({ text: "Maintains something.", cites: ["F99"] }, facts)).toBe(false);
  });
});
