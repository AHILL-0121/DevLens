import { describe, it, expect } from "vitest";
import { hashKey, PRIVACY_POLICY } from "./privacy";

describe("privacy", () => {
  it("hashKey is deterministic, secret-dependent and hides the input", () => {
    const a = hashKey("203.0.113.9", "s1");
    expect(a).toBe(hashKey("203.0.113.9", "s1"));
    expect(a).not.toBe(hashKey("203.0.113.9", "s2"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("policy documents the deletion route and retention", () => {
    expect(PRIVACY_POLICY.deletion.route).toBe("/api/me");
    expect(
      PRIVACY_POLICY.retention.some((r) => r.item.includes("snapshots") && r.period === "12 months"),
    ).toBe(true);
    expect(PRIVACY_POLICY.thirdParties.map((t) => t.name)).toEqual(
      expect.arrayContaining(["GitHub API", "Groq", "Neon", "Vercel"]),
    );
  });
});
