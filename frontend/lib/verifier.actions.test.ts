import { describe, it, expect } from "vitest";
import { verifyBullets, checkActions } from "./verifier";
import type { Fact } from "./insights";

const facts: Fact[] = [
  {
    id: "F1",
    kind: "skill",
    text: "Python shows evidence in 5 repositories (proficiency 3 of 4, confidence 70%).",
    values: { skill: "python", proficiency: 3, repos: 5 },
    source: "ml-toolkit",
  },
  {
    id: "F2",
    kind: "repo",
    text: "Repository ml-toolkit (Python) has 40 stars.",
    values: { stars: 40, language: "Python" },
    source: "ml-toolkit",
  },
  {
    id: "F3",
    kind: "activity",
    text: "In the last 12 months there were 300 commits, 24 pull requests, 18 reviews and 90 active days.",
    values: { commits: 300, pullRequests: 24, reviews: 18, activeDays: 90 },
  },
  {
    id: "F4",
    kind: "skill",
    text: "Docker shows evidence in 3 repositories (proficiency 2 of 4, confidence 50%).",
    values: { skill: "docker", proficiency: 2, repos: 3 },
  },
  {
    id: "F5",
    kind: "skill",
    text: "Metasploit shows evidence in 2 repositories (proficiency 2 of 4, confidence 50%).",
    values: { skill: "metasploit", proficiency: 2, repos: 2 },
  },
  {
    id: "F6",
    kind: "language",
    text: "Python makes up 80% of the code by bytes across analyzed repositories.",
    values: { language: "Python", percent: 80 },
  },
  {
    id: "F7",
    kind: "profile",
    text: "octocat has 8 public repositories on GitHub, 5 followers, and joined in 2011.",
    values: { publicRepos: 8 },
  },
  {
    id: "F8",
    kind: "repo",
    text: "Repository api-gw has 12 stars and reduced build time of 40 percent in CI.",
    values: { stars: 12 },
    source: "api-gw",
  },
];
const ok = (text: string, cites: string[]) => verifyBullets([{ text, cites }], facts)[0];

describe("verifier action/claim check: must reject", () => {
  const reject: [string, string[]][] = [
    ["Conducted vulnerability assessments using industry-standard penetration testing tools.", ["F1"]],
    [
      "Conducted vulnerability assessments using industry-standard penetration testing tools.",
      ["F1", "F2", "F3"],
    ],
    ["Led Python development.", ["F1"]],
    ["Architected Python systems.", ["F1"]],
    ["Managed a team of Python developers.", ["F1"]],
    ["Mentored junior developers in Python.", ["F1"]],
    ["Designed Python services.", ["F1"]],
    ["Optimized Python code paths.", ["F1"]],
    ["Secured Python services.", ["F1"]],
    ["Deployed Python services to production.", ["F1"]],
    ["Scaled Python workloads.", ["F1"]],
    ["Launched a Python product.", ["F1"]],
    ["Reduced latency by 30% in Python services.", ["F1"]],
    ["Increased test coverage across Python repositories.", ["F1"]],
    ["Improved performance of ml-toolkit.", ["F2"]],
    ["Performed penetration testing on Python apps.", ["F1"]],
    ["Strengthened security of Python services.", ["F1"]],
    ["Found a vulnerability in ml-toolkit.", ["F2"]],
    ["Migrated Python services to a new platform.", ["F1"]],
    ["Collaborated with stakeholders on Python projects.", ["F1"]],
    ["Automated Python pipelines.", ["F1"]],
    ["Built robust Python tooling.", ["F1"]],
    ["Contributed to Python projects.", ["F1"]],
  ];
  it.each(reject)("%s %j", (t, c) => {
    const r = ok(t, c);
    expect(r.ok, r.reasons.join(";")).toBe(false);
  });
  it("the old template line is rejected with an action reason", () => {
    const r = ok("Conducted vulnerability assessments using industry-standard penetration testing tools.", [
      "F1",
    ]);
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toMatch(/action "conducted"/);
    expect(r.reasons.join()).toMatch(/security/);
  });
});

describe("verifier action/claim check: must accept", () => {
  const accept: [string, string[]][] = [
    ["Maintains ml-toolkit (Python), which has 40 stars.", ["F2"]],
    ["Demonstrates Python across 5 repositories (proficiency 3 of 4).", ["F1"]],
    ["Writes mostly Python: 80% of analyzed code by bytes.", ["F6"]],
    ["Recorded 300 commits and 24 pull requests in the last 12 months.", ["F3"]],
    ["Conducted 18 reviews in the last 12 months.", ["F3"]],
    ["Contributed 24 pull requests in the last 12 months.", ["F3"]],
    ["Collaborated through 24 pull requests and 18 reviews.", ["F3"]],
    ["Deployed with Docker across 3 repositories.", ["F4"]],
    ["Built Python tooling.", ["F1"]],
    ["Maintained ml-toolkit with 40 stars.", ["F2"]],
    ["Reduced build time by 40 percent in api-gw.", ["F8"]],
    ["Works with Metasploit across 2 repositories on security tooling.", ["F5"]],
  ];
  it.each(accept)("%s %j", (t, c) => {
    const r = ok(t, c);
    expect(r.ok, r.reasons.join(";")).toBe(true);
  });
  it("security wording is allowed when a security-category skill fact is cited", () => {
    expect(checkActions("Explores security tooling with Metasploit.", [facts[4]])).toEqual([]);
  });
  it("verbs in the fact text itself are supported", () => {
    const f: Fact[] = [{ id: "F1", kind: "role", text: "Mentors contributors on foo", values: {} }];
    expect(verifyBullets([{ text: "Mentors contributors on foo.", cites: ["F1"] }], f)[0].ok).toBe(true);
  });
});
