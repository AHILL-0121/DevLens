import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/analysisService", () => ({
  runAnalysis: vi.fn(async (u: string) => {
    if (u === "boom") throw new Error("kaput");
    return { full: { strength: { total: 74 } } };
  }),
}));
import { GET } from "./route";

const call = (u: string) =>
  GET(
    new NextRequest(`http://localhost/api/badge/${u}`, {
      headers: { "x-forwarded-for": `9.9.9.${u.length}` },
    }),
    { params: { username: u } },
  );

describe("GET /api/badge/[username]", () => {
  it("returns an SVG with the score, svg content type and short cache", async () => {
    const r = await call("octocat");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/image\/svg\+xml/);
    expect(r.headers.get("cache-control")).toMatch(/max-age=300/);
    expect(await r.text()).toContain("profile strength 74");
  });
  it("invalid username -> grey unavailable badge, no throw", async () => {
    const r = await call("../orgs/x");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("unavailable");
  });
  it("analysis failure -> grey unavailable badge, no throw", async () => {
    const r = await call("boom");
    expect(await r.text()).toContain("unavailable");
  });
});
