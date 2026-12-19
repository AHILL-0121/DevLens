import fs from "node:fs";
import path from "node:path";
import type { GitHubData } from "@/types/profile";

export const FIXTURE_NOW = new Date("2026-12-01T00:00:00Z");
const DIR = path.resolve(__dirname, "../fixtures");

export interface Expected {
  expectedSkills: string[];
  acceptableExtras: string[];
  absentSkills: string[];
  bestRole: string | null;
  /** other roles that are defensible for ambiguous profiles */
  acceptableRoles?: string[];
  /** acceptable seniority `range` strings (only set where the label is defensible) */
  expectedSeniority?: string[];
}
export interface Fixture {
  name: string;
  data: Pick<GitHubData, "user" | "repos" | "truncated" | "contributions">;
  expected: Expected;
}

export function loadFixtures(): Fixture[] {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".expected.json"))
    .sort()
    .map((f) => {
      const name = f.replace(/\.json$/, "");
      return {
        name,
        data: JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")),
        expected: JSON.parse(fs.readFileSync(path.join(DIR, `${name}.expected.json`), "utf8")),
      };
    });
}
