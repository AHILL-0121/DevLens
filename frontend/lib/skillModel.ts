/**
 * Skill model: canonical taxonomy + evidence-based proficiency.
 *
 * - Taxonomy lives in data/skills.json (id, name, aliases, category, related, parents, packages).
 * - Matching is EXACT on aliases (word-boundary for free text) -- never substring `includes`.
 * - Evidence sources are pluggable (`SkillSource`); defaults: language bytes, topics, free text,
 *   dependency manifests, infra files.
 * - Proficiency 0-4 with confidence, recency decay (half-life 18 months), own-vs-fork weighting.
 * - Parents are IMPLIED upward (Next.js => React => JavaScript); related skills give capped
 *   "adjacent" partial credit that is never counted as a match.
 */
import skillsData from "@/data/skills.json";
import type { GitHubRepo, SkillEntry, SkillEvidence, SkillModel, SkillSourceId } from "@/types/profile";

export interface TaxonomySkill {
  id: string;
  name: string;
  aliases: string[];
  textUnsafeAliases: string[];
  category: string;
  related: string[];
  parents: string[];
  packages: string[];
}

const RAW: TaxonomySkill[] = (skillsData as { skills: TaxonomySkill[] }).skills;

export const TAXONOMY: ReadonlyMap<string, TaxonomySkill> = new Map(RAW.map((s) => [s.id, s]));

// symmetric related graph
const RELATED = new Map<string, Set<string>>();
for (const s of RAW) RELATED.set(s.id, new Set());
for (const s of RAW)
  for (const r of s.related) {
    RELATED.get(s.id)!.add(r);
    RELATED.get(r)?.add(s.id);
  }

export function getTaxonomySkill(id: string): TaxonomySkill | undefined {
  return TAXONOMY.get(id);
}
export function relatedSkills(id: string): string[] {
  return Array.from(RELATED.get(id) ?? []);
}
export function ancestorsOf(id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const stack = [...(TAXONOMY.get(id)?.parents ?? [])];
  while (stack.length) {
    const p = stack.shift()!;
    if (seen.has(p)) continue;
    seen.add(p);
    out.push(p);
    stack.push(...(TAXONOMY.get(p)?.parents ?? []));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alias matching
// ---------------------------------------------------------------------------
/** Normalise a token for exact lookup (topics, GitHub language names, package names). */
export function normalizeToken(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, " ");
}

/** exact-token index: topics / language names / aliases (including unsafe ones) -> skill id */
const EXACT = new Map<string, string>();
/** aliases allowed in free text (word-boundary) */
const TEXT_ALIASES: Array<{ alias: string; id: string; re: RegExp }> = [];
/** package name -> skill id (exact) and prefix wildcards */
const PACKAGE_EXACT = new Map<string, string>();
const PACKAGE_PREFIX: Array<{ prefix: string; id: string }> = [];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

(function buildIndexes() {
  const textSeen = new Set<string>();
  for (const s of RAW) {
    const unsafe = new Set(s.textUnsafeAliases.map(normalizeToken));
    const safeCandidates = [s.id.replace(/-/g, " "), s.id, s.name, ...s.aliases].map(normalizeToken);
    const all = new Set<string>([...safeCandidates, ...unsafe]);
    // topics use hyphens: also index hyphenated variants
    all.forEach((a) => {
      EXACT.set(a, s.id);
      EXACT.set(a.replace(/ /g, "-"), s.id);
    });
    for (const a of safeCandidates) {
      if (unsafe.has(a)) continue;
      if ((a.length < 3 && a !== "js" && !/[#+]/.test(a)) || textSeen.has(a + "|" + s.id)) continue;
      textSeen.add(a + "|" + s.id);
      // boundary: not preceded/followed by identifier-ish chars; '.' / '/' allowed after (sentence end)
      const re = new RegExp(`(?<![a-z0-9_+#.])${escapeRe(a).replace(/ /g, "[ \\-_]")}(?![a-z0-9_+#])`, "g");
      TEXT_ALIASES.push({ alias: a, id: s.id, re });
    }
    for (const p of s.packages) {
      const lp = p.toLowerCase();
      if (lp.endsWith("*")) PACKAGE_PREFIX.push({ prefix: lp.slice(0, -1), id: s.id });
      else PACKAGE_EXACT.set(lp, s.id);
    }
  }
  // longest alias first so "react native" is consumed before "react"
  TEXT_ALIASES.sort((a, b) => b.alias.length - a.alias.length);
})();

/** Exact (whole-token) lookup: a topic, GitHub language name or alias. */
export function lookupExact(token: string): string | undefined {
  return EXACT.get(normalizeToken(token));
}

export function lookupPackage(name: string): string | undefined {
  const n = name.trim().toLowerCase().replace(/_/g, "-");
  const direct = PACKAGE_EXACT.get(n) ?? PACKAGE_EXACT.get(name.trim().toLowerCase());
  if (direct) return direct;
  for (const p of PACKAGE_PREFIX) if (n.startsWith(p.prefix)) return p.id;
  return undefined;
}

/**
 * Find taxonomy skills mentioned in free text using word-boundary alias matching.
 * Ambiguous aliases (c, r, go, next, ...) are excluded here. Matched spans are
 * masked so longer aliases win ("react native" does not also yield "react").
 */
export function findSkillsInText(text: string): string[] {
  let t = ` ${text.toLowerCase()} `;
  const found = new Set<string>();
  for (const { id, re } of TEXT_ALIASES) {
    re.lastIndex = 0;
    if (re.test(t)) {
      found.add(id);
      re.lastIndex = 0;
      t = t.replace(re, (m) => " ".repeat(m.length));
    }
  }
  return Array.from(found);
}

// ---------------------------------------------------------------------------
// Manifest parsing
// ---------------------------------------------------------------------------
export function parseManifestDeps(file: string, content: string): string[] {
  const names = new Set<string>();
  try {
    if (file === "package.json") {
      const j = JSON.parse(content);
      for (const k of ["dependencies", "devDependencies", "peerDependencies"]) {
        Object.keys(j?.[k] ?? {}).forEach((n) => names.add(n));
      }
    } else if (file === "requirements.txt") {
      for (const line of content.split(/\r?\n/)) {
        const l = line.split("#")[0].trim();
        if (!l || l.startsWith("-")) continue;
        const m = /^([A-Za-z0-9_.-]+)/.exec(l);
        if (m) names.add(m[1]);
      }
    } else if (file === "pyproject.toml") {
      for (const m of content.matchAll(/["']([A-Za-z0-9_.-]+)\s*(?:\[[^\]]*\])?\s*(?:[<>=!~;,][^"']*)?["']/g))
        names.add(m[1]);
      for (const m of content.matchAll(/^([A-Za-z0-9_.-]+)\s*=\s*["'{]/gm)) names.add(m[1]);
    } else if (file === "go.mod") {
      for (const m of content.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+v/gm))
        names.add(m[1]);
    } else if (file === "Cargo.toml") {
      let inDeps = false;
      for (const line of content.split(/\r?\n/)) {
        const sec = /^\[(.+)\]/.exec(line.trim());
        if (sec) {
          inDeps = /dependencies/.test(sec[1]);
          continue;
        }
        const m = inDeps && /^([A-Za-z0-9_-]+)\s*=/.exec(line.trim());
        if (m) names.add(m[1]);
      }
    } else if (file === "pom.xml") {
      for (const m of content.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) names.add(m[1].trim());
    } else if (file === "Gemfile") {
      for (const m of content.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) names.add(m[1]);
    }
  } catch {
    /* malformed manifest: ignore */
  }
  return Array.from(names);
}

// ---------------------------------------------------------------------------
// Pluggable sources
// ---------------------------------------------------------------------------
export interface SourceHit {
  skill: string;
  source: SkillSourceId;
  /** 0..1 strength of this single piece of evidence */
  strength: number;
  detail: string;
  bytes?: number;
}

export interface SkillSource {
  id: string;
  extract(repo: GitHubRepo): SourceHit[];
}

export function bytesStrength(bytes: number): number {
  if (bytes <= 0) return 0;
  return Math.min(1, Math.log10(1 + bytes / 1024) / Math.log10(301));
}

export const languageBytesSource: SkillSource = {
  id: "language-bytes",
  extract(repo) {
    const hits: SourceHit[] = [];
    let langs = repo.languages;
    let estimated = false;
    if (!langs || Object.keys(langs).length === 0) {
      if (!repo.language) return hits;
      langs = { [repo.language]: Math.max(1, repo.size) * 1024 * 0.6 };
      estimated = true;
    }
    const total = Object.values(langs).reduce((a, b) => a + b, 0) || 1;
    for (const [lang, bytes] of Object.entries(langs)) {
      const share = bytes / total;
      if (share < 0.02 && bytes < 10_000) continue;
      const id = lookupExact(lang);
      if (!id) continue;
      hits.push({
        skill: id,
        source: "language-bytes",
        strength: bytesStrength(bytes) * (estimated ? 0.8 : 1),
        detail: `${lang}: ${(bytes / 1024).toFixed(0)} KB${estimated ? " (estimated from repo size)" : ""}`,
        bytes: Math.round(bytes),
      });
    }
    return hits;
  },
};

export const topicSource: SkillSource = {
  id: "topic",
  extract(repo) {
    const hits: SourceHit[] = [];
    for (const t of repo.topics ?? []) {
      const id = lookupExact(t);
      if (id) hits.push({ skill: id, source: "topic", strength: 0.5, detail: `topic "${t}"` });
    }
    return hits;
  },
};

export const textSource: SkillSource = {
  id: "text",
  extract(repo) {
    const text = `${repo.name.replace(/[-_]/g, " ")}. ${repo.description ?? ""}`;
    return findSkillsInText(text).map((id) => ({
      skill: id,
      source: "text" as const,
      strength: 0.15,
      detail: `mentioned in name/description`,
    }));
  },
};

export const manifestSource: SkillSource = {
  id: "manifest",
  extract(repo) {
    const hits: SourceHit[] = [];
    for (const [file, content] of Object.entries(repo.manifests ?? {})) {
      const seen = new Set<string>();
      for (const dep of parseManifestDeps(file, content)) {
        const id = lookupPackage(dep);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        hits.push({ skill: id, source: "manifest", strength: 0.7, detail: `${file}: ${dep}` });
      }
    }
    return hits;
  },
};

const INFRA_PATTERNS: Array<{ re: RegExp; skill: string }> = [
  { re: /(^|\/)dockerfile(\.|$)|(^|\/)docker-compose\.ya?ml$|(^|\/)compose\.ya?ml$/i, skill: "docker" },
  { re: /\.tf$|(^|\/)terraform\//i, skill: "terraform" },
  { re: /^\.github\/workflows\//, skill: "github-actions" },
  { re: /(^|\/)(k8s|kubernetes|manifests)\//i, skill: "kubernetes" },
  { re: /(^|\/)chart\.ya?ml$|^charts?\//i, skill: "helm" },
  { re: /(^|\/)jenkinsfile$/i, skill: "jenkins" },
  { re: /(^|\/)(playbook|site)\.ya?ml$|^ansible\//i, skill: "ansible" },
  { re: /(^|\/)nginx\.conf$/i, skill: "nginx" },
];

export const infraSource: SkillSource = {
  id: "infra",
  extract(repo) {
    const hits: SourceHit[] = [];
    const seen = new Set<string>();
    for (const f of repo.root_files ?? []) {
      for (const p of INFRA_PATTERNS) {
        if (p.re.test(f) && !seen.has(p.skill)) {
          seen.add(p.skill);
          hits.push({ skill: p.skill, source: "infra", strength: 0.6, detail: `file ${f}` });
        }
      }
    }
    return hits;
  },
};

export const DEFAULT_SOURCES: SkillSource[] = [
  languageBytesSource,
  topicSource,
  textSource,
  manifestSource,
  infraSource,
];

// ---------------------------------------------------------------------------
// Model builder
// ---------------------------------------------------------------------------
const HALF_LIFE_MONTHS = 18;
const MS_PER_MONTH = 30.44 * 24 * 3600 * 1000;
/** proficiency thresholds on the summed score */
const LEVELS = [0.2, 0.7, 2.0, 4.0];
export const ADJACENT_CAP = 0.3;
const MIN_DIRECT_EVIDENCE_SCORE = 0.03;

export interface BuildOptions {
  now?: Date;
  sources?: SkillSource[];
}

export function recencyFactor(repo: GitHubRepo, now: Date): number {
  const last = Date.parse(repo.pushed_at ?? repo.updated_at ?? repo.created_at);
  if (!Number.isFinite(last)) return 0.5;
  const months = Math.max(0, (now.getTime() - last) / MS_PER_MONTH);
  return Math.max(0.15, Math.pow(0.5, months / HALF_LIFE_MONTHS));
}

export function repoWeight(repo: GitHubRepo): number {
  const own = repo.fork ? 0.2 : 1;
  const arch = repo.archived ? 0.7 : 1;
  const quality = 0.85 + 0.15 * Math.min(1, Math.log10(1 + (repo.stargazers_count ?? 0)) / 2);
  return own * arch * quality;
}

function levelFor(score: number): 0 | 1 | 2 | 3 | 4 {
  let l = 0;
  for (const t of LEVELS) if (score >= t) l++;
  return l as 0 | 1 | 2 | 3 | 4;
}

interface Acc {
  score: number;
  repos: Map<string, number>;
  sources: Set<SkillSourceId>;
  evidence: SkillEvidence[];
  first?: string;
  last?: string;
  textOnly: boolean;
}

function nameOf(id: string): string {
  return TAXONOMY.get(id)?.name ?? id;
}

export function buildSkillModel(repos: GitHubRepo[], opts: BuildOptions = {}): SkillModel {
  const now = opts.now ?? new Date();
  const sources = opts.sources ?? DEFAULT_SOURCES;
  const acc = new Map<string, Acc>();
  const repoSkills: Record<string, string[]> = {};

  for (const repo of repos) {
    const rw = repoWeight(repo) * recencyFactor(repo, now);
    const perSkill = new Map<string, SourceHit[]>();
    for (const src of sources) {
      let hits: SourceHit[] = [];
      try {
        hits = src.extract(repo);
      } catch {
        hits = [];
      }
      for (const h of hits) {
        if (!TAXONOMY.has(h.skill)) continue;
        const arr = perSkill.get(h.skill) ?? [];
        arr.push(h);
        perSkill.set(h.skill, arr);
      }
    }
    const here = new Set<string>();
    perSkill.forEach((hits, skill) => {
      const strengths = hits.map((h) => h.strength).sort((a, b) => b - a);
      const p = Math.min(1.2, strengths[0] + 0.15 * strengths.slice(1).reduce((a, b) => a + b, 0)) * rw;
      let a = acc.get(skill);
      if (!a) {
        a = { score: 0, repos: new Map(), sources: new Set(), evidence: [], textOnly: true };
        acc.set(skill, a);
      }
      a.score += p;
      a.repos.set(repo.name, (a.repos.get(repo.name) ?? 0) + p);
      hits.forEach((h) => {
        a!.sources.add(h.source);
        if (h.source !== "text") a!.textOnly = false;
        a!.evidence.push({
          source: h.source,
          repo: repo.name,
          detail: h.detail,
          weight: +(h.strength * rw).toFixed(3),
          bytes: h.bytes,
        });
      });
      const created = repo.created_at;
      const pushed = repo.pushed_at ?? repo.updated_at;
      if (created && (!a.first || created < a.first)) a.first = created;
      if (pushed && (!a.last || pushed > a.last)) a.last = pushed;
      here.add(skill);
    });
    repoSkills[repo.name] = Array.from(here).sort();
  }

  const entries = new Map<string, SkillEntry>();
  acc.forEach((a, id) => {
    let prof = levelFor(a.score);
    if (a.textOnly) prof = Math.min(prof, 1) as 0 | 1;
    // Recency decay lowers proficiency but must not erase real (non-text) evidence: an old account that is 77% CSS by
    // bytes still knows CSS. Direct language/topic/manifest evidence earns at least "familiar" (1).
    if (prof === 0 && !a.textOnly && a.score >= MIN_DIRECT_EVIDENCE_SCORE) prof = 1;
    if (prof === 0) return; // not enough evidence to claim anything
    const base = 1 - Math.exp(-a.score / 2);
    const conf = Math.min(1, base * 0.7 + 0.1 * (a.sources.size - 1) + 0.05 * Math.min(4, a.repos.size - 1));
    const t = TAXONOMY.get(id)!;
    entries.set(id, {
      id,
      name: t.name,
      category: t.category,
      kind: "direct",
      proficiency: prof,
      confidence: +Math.max(0.05, conf).toFixed(2),
      score: +a.score.toFixed(3),
      repoCount: a.repos.size,
      firstSeen: a.first,
      lastSeen: a.last,
      evidence: a.evidence.sort((x, y) => y.weight - x.weight).slice(0, 10),
    });
  });

  // Implied: ancestors inherit the strongest descendant's proficiency.
  const direct = Array.from(entries.values());
  for (const e of direct) {
    for (const anc of ancestorsOf(e.id)) {
      const existing = entries.get(anc);
      const impliedEvidence: SkillEvidence = {
        source: "implied",
        detail: `implied by ${nameOf(e.id)} (${e.repoCount} repo${e.repoCount === 1 ? "" : "s"})`,
        weight: 0,
      };
      if (existing) {
        if (existing.kind === "direct" && existing.proficiency < e.proficiency) {
          existing.proficiency = e.proficiency;
          existing.evidence.push(impliedEvidence);
          existing.via = [...(existing.via ?? []), e.id];
        }
      } else {
        const t = TAXONOMY.get(anc)!;
        entries.set(anc, {
          id: anc,
          name: t.name,
          category: t.category,
          kind: "implied",
          proficiency: e.proficiency,
          confidence: +(e.confidence * 0.8).toFixed(2),
          score: +e.score.toFixed(3),
          repoCount: e.repoCount,
          firstSeen: e.firstSeen,
          lastSeen: e.lastSeen,
          evidence: [impliedEvidence],
          via: [e.id],
        });
      }
    }
  }

  // Adjacent: capped partial credit from related skills.
  const adjacent: SkillEntry[] = [];
  TAXONOMY.forEach((t, id) => {
    if (entries.has(id)) return;
    let best = 0;
    const via: string[] = [];
    for (const r of RELATED.get(id) ?? []) {
      const e = entries.get(r);
      if (!e) continue;
      via.push(r);
      best = Math.max(best, e.proficiency);
    }
    if (best < 1) return;
    const credit = Math.min(ADJACENT_CAP, 0.075 * best);
    adjacent.push({
      id,
      name: t.name,
      category: t.category,
      kind: "adjacent",
      proficiency: 0,
      confidence: 0.3,
      score: +credit.toFixed(3),
      repoCount: 0,
      evidence: [
        {
          source: "adjacent",
          detail: `related to ${via.map(nameOf).join(", ")}`,
          weight: +credit.toFixed(3),
        },
      ],
      via,
    });
  });

  const skills = [
    ...Array.from(entries.values()).sort(
      (a, b) => b.proficiency - a.proficiency || b.score - a.score || a.id.localeCompare(b.id),
    ),
    ...adjacent.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)),
  ];

  return { skills, repoSkills, repoCount: repos.length, sourcesUsed: sources.map((s) => s.id) };
}

// ---------------------------------------------------------------------------
// Helpers over a built model
// ---------------------------------------------------------------------------
export function getSkill(model: SkillModel, id: string): SkillEntry | undefined {
  return model.skills.find((s) => s.id === id);
}

/** Skills with direct or implied evidence (proficiency >= minProficiency). */
export function heldSkills(model: SkillModel, minProficiency = 1): SkillEntry[] {
  return model.skills.filter((s) => s.kind !== "adjacent" && s.proficiency >= minProficiency);
}

/** Credit 0..1 for a skill: held proficiency maps to credit; adjacent gives its capped partial credit. */
export const PROFICIENCY_CREDIT = [0, 0.4, 0.75, 1, 1] as const;
export function skillCredit(entry: SkillEntry | undefined): {
  credit: number;
  status: "have" | "adjacent" | "gap";
} {
  if (!entry) return { credit: 0, status: "gap" };
  if (entry.kind === "adjacent") return { credit: entry.score, status: "adjacent" };
  return { credit: PROFICIENCY_CREDIT[entry.proficiency], status: entry.proficiency >= 1 ? "have" : "gap" };
}

/**
 * Build a minimal model from plain skill names (exact alias lookup only). Used for
 * legacy callers and tests; real analysis should use buildSkillModel(repos).
 */
export function skillModelFromNames(names: string[], proficiency: 1 | 2 | 3 | 4 = 2): SkillModel {
  const ids = new Set<string>();
  for (const n of names) {
    const id = lookupExact(n);
    if (id) ids.add(id);
  }
  const entries = new Map<string, SkillEntry>();
  const mk = (id: string, kind: "direct" | "implied", via?: string): SkillEntry => {
    const t = TAXONOMY.get(id)!;
    return {
      id,
      name: t.name,
      category: t.category,
      kind,
      proficiency,
      confidence: 0.5,
      score: 1,
      repoCount: 1,
      evidence: [
        {
          source: kind === "direct" ? "topic" : "implied",
          detail: kind === "direct" ? "supplied skill name" : `implied by ${via}`,
          weight: 1,
        },
      ],
      via: via ? [via] : undefined,
    };
  };
  ids.forEach((id) => entries.set(id, mk(id, "direct")));
  ids.forEach((id) => {
    for (const a of ancestorsOf(id)) if (!entries.has(a)) entries.set(a, mk(a, "implied", id));
  });
  const adjacent: SkillEntry[] = [];
  TAXONOMY.forEach((t, id) => {
    if (entries.has(id)) return;
    const via = relatedSkills(id).filter((r) => entries.has(r));
    if (!via.length) return;
    const credit = Math.min(ADJACENT_CAP, 0.075 * proficiency);
    adjacent.push({
      id,
      name: t.name,
      category: t.category,
      kind: "adjacent",
      proficiency: 0,
      confidence: 0.3,
      score: credit,
      repoCount: 0,
      evidence: [{ source: "adjacent", detail: `related to ${via.map(nameOf).join(", ")}`, weight: credit }],
      via,
    });
  });
  return {
    skills: [...Array.from(entries.values()), ...adjacent],
    repoSkills: {},
    repoCount: 0,
    sourcesUsed: ["names"],
  };
}
