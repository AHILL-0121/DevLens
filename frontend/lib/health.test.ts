import { describe, expect, it } from "vitest";
import { computeHealth } from "@/lib/health";

const base = {
  llmConfigured: true,
  githubTokenConfigured: false,
  oauthConfigured: false,
  now: () => new Date("2026-12-19T00:00:00Z"),
};

describe("computeHealth", () => {
  it("database skipped when no probe is provided; status ok", async () => {
    const r = await computeHealth(base);
    expect(r).toEqual({
      status: "ok",
      time: "2026-12-19T00:00:00.000Z",
      checks: {
        database: "skipped",
        llm: "configured",
        githubToken: "not_configured",
        oauth: "not_configured",
      },
    });
  });
  it("database ok when the probe resolves", async () => {
    const r = await computeHealth({ ...base, database: async () => [{ "?column?": 1 }] });
    expect(r.checks.database).toBe("ok");
    expect(r.status).toBe("ok");
  });
  it("database error -> degraded, and the error text is never exposed", async () => {
    const r = await computeHealth({
      ...base,
      database: async () => {
        throw new Error("password authentication failed for user secret_user at postgresql://u:p@host/db");
      },
    });
    expect(r.checks.database).toBe("error");
    expect(r.status).toBe("degraded");
    expect(JSON.stringify(r)).not.toMatch(/secret_user|postgresql|password/);
  });
  it("a hanging probe times out", async () => {
    const t0 = Date.now();
    const r = await computeHealth({ ...base, timeoutMs: 30, database: () => new Promise(() => {}) });
    expect(r.checks.database).toBe("error");
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it("missing optional config is reported but is not degradation", async () => {
    const r = await computeHealth({
      llmConfigured: false,
      githubTokenConfigured: false,
      oauthConfigured: false,
    });
    expect(r.status).toBe("ok");
    expect(r.checks).toMatchObject({
      llm: "not_configured",
      githubToken: "not_configured",
      oauth: "not_configured",
    });
  });
  it("output has only the documented keys", async () => {
    const r = await computeHealth({ ...base, githubTokenConfigured: true, oauthConfigured: true });
    expect(Object.keys(r).sort()).toEqual(["checks", "status", "time"]);
    expect(Object.keys(r.checks).sort()).toEqual(["database", "githubToken", "llm", "oauth"]);
  });
});
