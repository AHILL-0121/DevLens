import { describe, expect, it } from "vitest";
import { pickSiteUrl } from "@/lib/siteUrl";

describe("pickSiteUrl", () => {
  it("handles a comma-separated list (the value that crashed the layout)", () => {
    const raw = "http://localhost:3000,https://devlens.example.com/";
    expect(pickSiteUrl(raw, false)).toBe("http://localhost:3000");
    expect(pickSiteUrl(raw, true)).toBe("https://devlens.example.com");
  });
  it("returns undefined for empty or invalid input instead of throwing", () => {
    expect(pickSiteUrl(undefined)).toBeUndefined();
    expect(pickSiteUrl("")).toBeUndefined();
    expect(pickSiteUrl("not a url, also bad")).toBeUndefined();
    expect(pickSiteUrl("ftp://example.com")).toBeUndefined();
  });
  it("strips paths and trailing slashes", () => {
    expect(pickSiteUrl("https://a.example.com/some/path/")).toBe("https://a.example.com");
  });
});
