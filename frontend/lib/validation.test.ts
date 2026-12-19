import { describe, it, expect } from "vitest";
import { usernameSchema, createReportBody, deleteAccountBody } from "./validation";
import { getEnv } from "./env";

describe("usernameSchema", () => {
  it("accepts valid logins", () => {
    for (const u of ["octocat", "a", "a-b-c", "A1", "x".repeat(39)])
      expect(usernameSchema.safeParse(u).success).toBe(true);
  });
  it("rejects path tricks and bad shapes", () => {
    for (const u of ["", "../x", "a/b", "a?b", "-a", "a#b", "x".repeat(40), "a b", "a_b"])
      expect(usernameSchema.safeParse(u).success).toBe(false);
  });
});

describe("createReportBody", () => {
  it("accepts username + isPublic + note and defaults isPublic to false", () => {
    expect(
      createReportBody.safeParse({ githubUsername: "octocat", isPublic: true, note: "hi" }).success,
    ).toBe(true);
    const r = createReportBody.parse({ githubUsername: "octocat" });
    expect(r.isPublic).toBe(false);
  });
  it("rejects client-supplied report data and scores (strict)", () => {
    expect(createReportBody.safeParse({ githubUsername: "octocat", reportData: {} }).success).toBe(false);
    expect(createReportBody.safeParse({ githubUsername: "octocat", atsScore: 100 }).success).toBe(false);
  });
  it("rejects bad usernames and long notes", () => {
    expect(createReportBody.safeParse({ githubUsername: "../x" }).success).toBe(false);
    expect(createReportBody.safeParse({ githubUsername: "a", note: "x".repeat(281) }).success).toBe(false);
  });
});

describe("deleteAccountBody", () => {
  it("requires the exact confirmation", () => {
    expect(deleteAccountBody.safeParse({ confirm: "DELETE" }).success).toBe(true);
    expect(deleteAccountBody.safeParse({ confirm: "delete" }).success).toBe(false);
    expect(deleteAccountBody.safeParse({}).success).toBe(false);
  });
});

describe("getEnv", () => {
  it("lists missing vars readably", () => {
    expect(() => getEnv({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toThrow(/NEXTAUTH_SECRET/);
  });
  it("passes with required vars and applies defaults", () => {
    const e = getEnv({
      NODE_ENV: "test",
      NEXTAUTH_SECRET: "x".repeat(32),
      GITHUB_CLIENT_ID: "a",
      GITHUB_CLIENT_SECRET: "b",
      DATABASE_URL: "postgresql://u:p@h/db",
      GROQ_API_KEY: "",
    } as NodeJS.ProcessEnv);
    expect(e.LLM_MODEL).toBe("openai/gpt-oss-120b");
    expect(e.GROQ_API_KEY).toBeUndefined();
    expect(e.RATE_LIMIT_STORE).toBe("memory");
  });
});
