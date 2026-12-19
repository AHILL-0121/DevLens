import { describe, expect, it } from "vitest";
import {
  buildSkillModel,
  findSkillsInText,
  getSkill,
  heldSkills,
  lookupExact,
  parseManifestDeps,
  TAXONOMY,
} from "@/lib/skillModel";
import type { GitHubRepo } from "@/types/profile";

const NOW = new Date("2026-12-01T00:00:00Z");
function mk(name: string, o: Partial<GitHubRepo> = {}): GitHubRepo {
  return {
    id: 1,
    name,
    full_name: `u/${name}`,
    description: null,
    html_url: `https://github.com/u/${name}`,
    language: null,
    stargazers_count: 0,
    forks_count: 0,
    updated_at: "2026-11-01T00:00:00Z",
    pushed_at: "2026-11-01T00:00:00Z",
    created_at: "2025-01-01T00:00:00Z",
    topics: [],
    size: 200,
    ...o,
  };
}

describe("taxonomy", () => {
  it("has at least 120 skills with valid references", () => {
    expect(TAXONOMY.size).toBeGreaterThanOrEqual(120);
    TAXONOMY.forEach((s) => {
      [...s.related, ...s.parents].forEach((r) => expect(TAXONOMY.has(r), `${s.id} -> ${r}`).toBe(true));
    });
  });
});

describe("alias matching (no substring includes)", () => {
  it("does not match java inside javascript, go inside mongodb, r/c inside words", () => {
    expect(findSkillsInText("A javascript project with mongodb and django")).not.toEqual(
      expect.arrayContaining(["java", "go"]),
    );
    expect(findSkillsInText("rapid capital forest interest next steps")).toEqual([]);
    expect(findSkillsInText("Reactive programming")).not.toContain("react");
  });
  it("matches whole words and longest alias first", () => {
    expect(findSkillsInText("Mobile app in React Native")).toEqual(["react-native"]);
    expect(findSkillsInText("uses Node.js, PostgreSQL and C++")).toEqual(
      expect.arrayContaining(["nodejs", "postgresql", "cpp"]),
    );
    expect(findSkillsInText("written in c")).toEqual([]);
  });
  it("normalises framework names correctly (C-02)", () => {
    for (const [name, id] of [
      ["reactjs", "react"],
      ["Node.js", "nodejs"],
      ["Vue.js", "vue"],
      ["Next.js", "nextjs"],
      ["Express.js", "express"],
      ["next-js", "nextjs"],
    ]) {
      expect(lookupExact(name)).toBe(id);
    }
    expect(lookupExact("Jupyter Notebook")).toBe("jupyter");
  });
});

describe("manifests", () => {
  it("parses package.json, requirements.txt, go.mod, pom.xml", () => {
    expect(
      parseManifestDeps(
        "package.json",
        '{"dependencies":{"react":"1"},"devDependencies":{"jest":"1"}}',
      ).sort(),
    ).toEqual(["jest", "react"]);
    expect(parseManifestDeps("requirements.txt", "torch==2.0\n# c\nPandas>=1\n-r other.txt")).toEqual([
      "torch",
      "Pandas",
    ]);
    expect(parseManifestDeps("go.mod", "require (\n\tgithub.com/gin-gonic/gin v1.9.0\n)")).toEqual([
      "github.com/gin-gonic/gin",
    ]);
    expect(parseManifestDeps("pom.xml", "<artifactId>spring-boot-starter-web</artifactId>")).toEqual([
      "spring-boot-starter-web",
    ]);
    expect(parseManifestDeps("package.json", "not json")).toEqual([]);
  });
});

describe("buildSkillModel", () => {
  it("derives proficiency from bytes and implies parents", () => {
    const m = buildSkillModel([mk("a", { languages: { TypeScript: 300_000 }, topics: ["nextjs"] })], {
      now: NOW,
    });
    expect(getSkill(m, "typescript")?.proficiency).toBeGreaterThanOrEqual(2);
    expect(getSkill(m, "javascript")?.kind).toBe("implied");
    expect(getSkill(m, "react")?.kind).toBe("implied");
    expect(getSkill(m, "nextjs")?.evidence.some((e) => e.source === "topic")).toBe(true);
  });
  it("applies recency decay", () => {
    const fresh = buildSkillModel([mk("a", { languages: { Rust: 100_000 } })], { now: NOW });
    const old = buildSkillModel(
      [
        mk("a", {
          languages: { Rust: 100_000 },
          pushed_at: "2024-06-01T00:00:00Z",
          updated_at: "2024-06-01T00:00:00Z",
        }),
      ],
      { now: NOW },
    );
    expect(getSkill(fresh, "rust")!.score).toBeGreaterThan(getSkill(old, "rust")!.score * 2);
  });
  it("weights forks far below own repos", () => {
    const three = (fork: boolean) => ["a", "b", "c"].map((n) => mk(n, { languages: { Go: 100_000 }, fork }));
    const own = buildSkillModel(three(false), { now: NOW });
    const fork = buildSkillModel(three(true), { now: NOW });
    expect(getSkill(fork, "go")!.score).toBeLessThan(getSkill(own, "go")!.score * 0.3);
  });
  it("text-only mentions never exceed proficiency 1 and one mention is not enough", () => {
    const one = buildSkillModel([mk("a", { description: "a tiny rust experiment" })], { now: NOW });
    expect(getSkill(one, "rust")).toBeUndefined();
    const many = buildSkillModel(
      [1, 2, 3, 4, 5, 6].map((i) => mk(`r${i}`, { description: "rust experiment" })),
      { now: NOW },
    );
    expect(getSkill(many, "rust")?.proficiency).toBe(1);
  });
  it("adjacent credit is labelled, capped and never counted as held", () => {
    const m = buildSkillModel(
      [mk("a", { languages: { Dockerfile: 40_000, Shell: 20_000 }, topics: ["docker"] })],
      { now: NOW },
    );
    const k8s = getSkill(m, "kubernetes");
    expect(k8s?.kind).toBe("adjacent");
    expect(k8s!.score).toBeLessThanOrEqual(0.3);
    expect(heldSkills(m).some((s) => s.id === "kubernetes")).toBe(false);
  });
  it("every held skill carries evidence", () => {
    const m = buildSkillModel(
      [mk("a", { languages: { Python: 80_000 }, manifests: { "requirements.txt": "torch\npandas" } })],
      { now: NOW },
    );
    for (const s of heldSkills(m)) expect(s.evidence.length).toBeGreaterThan(0);
    expect(getSkill(m, "pytorch")?.evidence.some((e) => e.source === "manifest")).toBe(true);
  });
  it("is deterministic and does not mutate input", () => {
    const repos = [mk("a", { languages: { Python: 50_000 } }), mk("b", { languages: { Go: 50_000 } })];
    const copy = JSON.stringify(repos);
    expect(buildSkillModel(repos, { now: NOW })).toEqual(buildSkillModel(repos, { now: NOW }));
    expect(JSON.stringify(repos)).toBe(copy);
  });
});
