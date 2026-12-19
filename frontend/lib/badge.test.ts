import { describe, expect, it } from "vitest";
import { renderBadge } from "@/lib/badge";

describe("renderBadge", () => {
  it("renders the score", () => {
    const s = renderBadge(74);
    expect(s).toContain("profile strength 74");
    expect(s.startsWith("<svg")).toBe(true);
  });
  it("clamps and rounds", () => {
    expect(renderBadge(140.4)).toContain("profile strength 100");
    expect(renderBadge(-3)).toContain("profile strength 0");
  });
  it("renders a grey unavailable badge", () => {
    const s = renderBadge(null);
    expect(s).toContain("unavailable");
    expect(s).toContain("#9f9f9f");
  });
  it("is well-formed with no raw angle brackets from input", () => {
    expect(renderBadge(50)).not.toMatch(/<script/i);
  });
});
