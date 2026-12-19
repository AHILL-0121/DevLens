// Deterministic groundedness verifier. No LLM involved.
// A claim passes only if every number, proper-noun-like token, technology term and
// strong superlative in its text is supported by the facts it cites.
import type { Fact } from "./insights";
import skillsData from "@/data/skills.json";

const SKILL_CATEGORY = new Map<string, string>(
  (skillsData as { skills: { id: string; category: string }[] }).skills.map((s) => [s.id, s.category]),
);

export interface Claim {
  text: string;
  cites: string[];
}

export interface Verdict {
  ok: boolean;
  reasons: string[];
}

export interface ClaimVerdict extends Verdict {
  claim: Claim;
}

const WORD_NUMBERS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  twenty: 20,
  thirty: 30,
  fifty: 50,
  hundred: 100,
  thousand: 1000,
  dozen: 12,
};

/** Superlatives / seniority claims: supported only if the same word family appears in cited facts. */
const SUPERLATIVE_FAMILIES: [string, RegExp, RegExp][] = [
  ["expert", /\bexpert(?:s|ise|ly)?\b/i, /\bexpert/i],
  ["extensive", /\bextensive(?:ly)?\b/i, /\bextensive/i],
  [
    "led",
    /\b(?:led|leading|leader|spearhead(?:ed)?|headed)\b/i,
    /\b(?:led|lead(?:s|er|ing)?|spearhead|owner|maintainer|maintains?)\b/i,
  ],
  ["architected", /\barchitect(?:ed|ing)\b/i, /\barchitect/i],
  ["pioneered", /\bpioneer(?:ed|ing)\b/i, /\bpioneer/i],
  ["mastery", /\bmaster(?:ed|y)\b/i, /\bmaster(?:ed|y)\b/i],
  [
    "world-class",
    /\bworld-class\b|\bbest-in-class\b|\bcutting-edge\b|\bstate-of-the-art\b/i,
    /world-class|best-in-class|cutting-edge|state-of-the-art/i,
  ],
  ["senior", /\b(?:senior|principal|staff|veteran)\b/i, /\b(?:senior|principal|staff|veteran)\b/i],
  ["proven", /\b(?:proven|seasoned|highly skilled)\b/i, /\b(?:proven|seasoned|highly skilled)\b/i],
  ["production", /\b(?:production-grade|enterprise-grade|enterprise)\b/i, /\b(?:production|enterprise)/i],
  ["million", /\b(?:millions?|billions?)\b/i, /\b(?:millions?|billions?)\b/i],
];

/** Lower-case technology terms that must be backed by facts even when not capitalised. */
const TECH_TERMS = [
  "javascript",
  "typescript",
  "python",
  "java",
  "kotlin",
  "swift",
  "golang",
  "rust",
  "ruby",
  "php",
  "c++",
  "c#",
  "scala",
  "haskell",
  "elixir",
  "dart",
  "react",
  "vue",
  "angular",
  "svelte",
  "next.js",
  "node.js",
  "nodejs",
  "express",
  "django",
  "flask",
  "fastapi",
  "spring",
  "rails",
  "laravel",
  "docker",
  "kubernetes",
  "terraform",
  "ansible",
  "aws",
  "gcp",
  "azure",
  "postgres",
  "postgresql",
  "mysql",
  "mongodb",
  "redis",
  "graphql",
  "kafka",
  "tensorflow",
  "pytorch",
  "pandas",
  "numpy",
  "scikit-learn",
  "tailwind",
  "webpack",
  "jenkins",
  "linux",
  "nginx",
  "flutter",
  "unity",
  "microservices",
  "ci/cd",
  "machine learning",
  "deep learning",
  "devops",
  "pentest",
  "penetration testing",
  "vulnerability",
  "owasp",
  "llm",
  "nlp",
];

/** Capitalised / acronym tokens that need no support. */
const GENERIC_PROPER = new Set([
  "github",
  "api",
  "apis",
  "ui",
  "ux",
  "cli",
  "sdk",
  "oss",
  "i",
  "url",
  "http",
  "json",
  "html",
  "css",
  "sql",
  "ai",
  "ml",
  "id",
  "ci",
  "readme",
  "open-source",
  "linkedin",
  "devlens",
]);

const TITLE_SRC = "cto|ceo|cfo|coo|vp|founder|co-founder|cofounder|director|chief|head of|manager|president";
const TITLE_RE = new RegExp(`\\b(?:${TITLE_SRC})\\b`, "i");
const TITLE_RE_G = new RegExp(`\\b(?:${TITLE_SRC})\\b`, "gi");
const TRUSTED_TITLE_KINDS = new Set(["role", "title"]);

function norm(s: string): string {
  return s.toLowerCase().replace(/[\u2018\u2019]/g, "'");
}

export function sanitizeControlChars(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
    "",
  );
}

export interface ExtractedNumber {
  raw: string;
  value: number;
  approx: boolean; // written with k/m suffix, so rounding is tolerated
  percent: boolean;
}

const NUM_RE = /(?<![\w.#])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(%|[kKmM](?![a-zA-Z]))?/g;

export function extractNumbers(text: string): ExtractedNumber[] {
  const out: ExtractedNumber[] = [];
  for (const m of text.matchAll(NUM_RE)) {
    let v = parseFloat(m[1].replace(/,/g, "") + (m[2] ?? ""));
    const suf = m[3]?.toLowerCase();
    if (suf === "k") v *= 1e3;
    else if (suf === "m") v *= 1e6;
    out.push({ raw: m[0].trim(), value: v, approx: suf === "k" || suf === "m", percent: suf === "%" });
  }
  for (const w of norm(text).match(/\b[a-z]+\b/g) ?? []) {
    if (w in WORD_NUMBERS) out.push({ raw: w, value: WORD_NUMBERS[w], approx: false, percent: false });
  }
  return out;
}

function factCorpus(facts: Fact[]) {
  const text = facts
    .map((f) => [f.text, f.source ?? "", ...Object.values(f.values ?? {}).map(String)].join(" "))
    .join(" \n ");
  const nums: ExtractedNumber[] = extractNumbers(text);
  for (const f of facts) {
    for (const v of Object.values(f.values ?? {})) {
      if (typeof v === "number" && Number.isFinite(v))
        nums.push({ raw: String(v), value: v, approx: false, percent: false });
    }
  }
  return { lower: norm(text), nums };
}

function numberSupported(n: ExtractedNumber, nums: ExtractedNumber[]): boolean {
  return nums.some((c) => {
    if (c.value === n.value) return true;
    if (n.approx && n.value !== 0 && Math.abs(c.value - n.value) / n.value <= 0.05) return true;
    // fact stores a 0-1 ratio, bullet says percent
    if (n.percent && Math.abs(c.value * 100 - n.value) < 0.5) return true;
    // bullet rounds a decimal fact to an integer percent
    if (n.percent && Math.abs(c.value - n.value) < 0.5 && !Number.isInteger(c.value)) return true;
    return false;
  });
}

function hasTerm(lowerCorpus: string, term: string): boolean {
  const esc = term.toLowerCase().replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, "i").test(lowerCorpus);
}

function stripTok(t: string): string {
  return t
    .replace(/^[("'\u201c\u2018\[]+/, "")
    .replace(/(?:'s|\u2019s)$/i, "")
    .replace(/[)"'\u201d\u2019\],;:!?]+$/, "")
    .replace(/\.+$/, "");
}

/** Proper-noun-ish tokens: Capitalised words not at sentence start, acronyms, camelCase, snake_case, a.b, a/b. */
export function extractProperNouns(text: string): string[] {
  const toks = text.split(/\s+/).filter(Boolean);
  const found = new Set<string>();
  let sentenceStart = true;
  for (const raw of toks) {
    const endsSentence = /[.!?]$/.test(raw) && !/\.\w+$/.test(raw);
    const t = stripTok(raw);
    const wasStart = sentenceStart;
    sentenceStart = endsSentence;
    if (!t || /^\d/.test(t)) continue;
    const isAcronym = /^[A-Z][A-Z0-9+#]+$/.test(t) && t.length >= 2;
    const isCap = /^[A-Z]/.test(t) && !wasStart;
    const isCamel = /[a-z][A-Z]/.test(t);
    const isRepoish = /[_\/]/.test(t) || /[a-z0-9]\.[a-z]/i.test(t);
    if (isAcronym || isCap || isCamel || isRepoish) {
      // split on connectors so "Python/Django" checks both
      for (const part of t.split(/[\/,]/).filter(Boolean)) {
        const p = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+#]+$/g, "");
        if (p) found.add(p);
      }
    }
  }
  return [...found];
}

// ---------- action-verb / claim check ----------
// Verbs that assert work being done. A bullet may use one only when a cited fact plausibly
// supports the same action; otherwise the model (or a template) is inventing work.

const factText = (fs: Fact[]) =>
  norm(
    fs
      .map((f) => [f.text, f.source ?? "", ...Object.values(f.values ?? {}).map(String)].join(" "))
      .join(" \n "),
  );
const hasKind = (fs: Fact[], ...kinds: string[]) => fs.some((f) => kinds.includes(f.kind));
const numeric = (f: Fact) =>
  Object.values(f.values ?? {}).some((v) => typeof v === "number") || /\d/.test(f.text);

function skillCategories(fs: Fact[]): Set<string> {
  const out = new Set<string>();
  for (const f of fs) {
    const id = f.values?.skill;
    if (typeof id === "string" && SKILL_CATEGORY.has(id)) out.add(SKILL_CATEGORY.get(id) as string);
    const role = f.values?.roleId;
    if (typeof role === "string") out.add(`role:${role}`);
  }
  return out;
}

interface VerbRule {
  name: string;
  re: RegExp;
  /** true when the cited facts plausibly support this action */
  supported: (fs: Fact[], text: string, lowerFacts: string) => boolean;
}

const stem = (s: RegExp) => (_fs: Fact[], _t: string, lf: string) => s.test(lf);
const stemOrRepo = (s: RegExp) => (fs: Fact[], _t: string, lf: string) => s.test(lf) || hasKind(fs, "repo");

/** first content words after the verb (crude determiner/adverb skipping) */
function objectWords(text: string, verbRe: RegExp): string[] {
  const m = verbRe.exec(text);
  if (!m) return [];
  const rest =
    text
      .slice(m.index + m[0].length)
      .toLowerCase()
      .match(/[a-z][a-z-]+/g) ?? [];
  const skip = new Set([
    "the",
    "and",
    "of",
    "by",
    "to",
    "in",
    "on",
    "for",
    "with",
    "its",
    "their",
    "overall",
    "significantly",
    "average",
    "total",
    "from",
    "more",
    "less",
  ]);
  return rest.filter((w) => !skip.has(w) && w.length > 2).slice(0, 1);
}

const VERB_RULES: VerbRule[] = [
  {
    name: "conducted",
    re: /\b(?:conduct(?:ed|s|ing)?|perform(?:ed|s|ing)?|carried out|undert(?:ook|aken))\b/i,
    supported: (fs, t, lf) =>
      /\b(?:conduct|perform|carried out)/.test(lf) ||
      (/\breviews?\b/i.test(t) && fs.some((f) => Number(f.values?.reviews) > 0)),
  },
  {
    name: "managed",
    re: /\b(?:manag(?:ed|es|ing)|supervis(?:ed|es|ing)|oversaw|overseeing|coordinat(?:ed|es|ing)|directed)\b/i,
    supported: stem(/\b(?:manag|supervis|oversaw|coordinat|directed)/),
  },
  {
    name: "mentored",
    re: /\b(?:mentor(?:ed|s|ing)?|coach(?:ed|es|ing)?|taught|trained|onboard(?:ed|ing)?)\b/i,
    supported: stem(/\b(?:mentor|coach|taught|trained|onboard)/),
  },
  {
    name: "designed",
    re: /\b(?:design(?:ed|s|ing)?|engineer(?:ed|ing)|devised)\b/i,
    supported: stemOrRepo(/\b(?:design|engineer)/),
  },
  {
    name: "optimized",
    re: /\b(?:optimi[sz](?:ed|es|ing|ation)?|streamlin(?:ed|es|ing)|accelerat(?:ed|es|ing)|fine-tun(?:ed|ing))\b/i,
    supported: stem(/\b(?:optimi|streamlin|accelerat|fine-tun|performance)/),
  },
  {
    name: "secured",
    re: /\b(?:secur(?:ed|es|ing)|harden(?:ed|ing)|safeguard(?:ed|ing)?|protect(?:ed|s|ing))\b/i,
    supported: (fs, _t, lf) =>
      /\b(?:secur|harden|protect|safeguard)/.test(lf) ||
      skillCategories(fs).has("security") ||
      skillCategories(fs).has("role:security"),
  },
  {
    name: "deployed",
    re: /\b(?:deploy(?:ed|s|ing|ment)?|shipp?(?:ed|ing)|rolled out|rolling out)\b/i,
    supported: (fs, _t, lf) =>
      /\b(?:deploy|ship|release|docker|kubernetes|vercel|terraform|workflow|helm|ansible|heroku|netlify)|\bci\b/.test(
        lf,
      ) ||
      skillCategories(fs).has("devops") ||
      skillCategories(fs).has("cloud"),
  },
  { name: "scaled", re: /\bscal(?:ed|es|ing)\b/i, supported: stem(/\bscal/) },
  {
    name: "launched",
    re: /\b(?:launch(?:ed|es|ing)?|releas(?:ed|es|ing)|open-sourced)\b/i,
    supported: stemOrRepo(/\b(?:launch|releas|open-sourc)/),
  },
  {
    name: "migrated",
    re: /\b(?:migrat(?:ed|es|ing)|refactor(?:ed|ing)|modernis?ed|moderniz(?:ed|ing)|rewr(?:ote|itten)|overhaul(?:ed|ing))\b/i,
    supported: stem(/\b(?:migrat|refactor|moderni|rewr|overhaul)/),
  },
  {
    name: "automated",
    re: /\b(?:integrat(?:ed|es|ing)|automat(?:ed|es|ing)|orchestrat(?:ed|ing))\b/i,
    supported: stem(/\b(?:integrat|automat|orchestrat|workflow)|\bci\b/),
  },
  {
    name: "collaborated",
    re: /\b(?:collaborat(?:ed|es|ing)|partnered|cross-functional)\b/i,
    supported: (fs, _t, lf) =>
      /\b(?:collaborat|partner)/.test(lf) ||
      fs.some((f) => Number(f.values?.pullRequests) > 0 || Number(f.values?.reviews) > 0),
  },
  {
    name: "served clients",
    re: /\b(?:stakeholders?|clients?|customers?|production traffic)\b/i,
    supported: stem(/\b(?:stakeholder|client|customer|traffic)/),
  },
  {
    name: "maintained",
    re: /\b(?:maintain(?:ed|s|ing)?|maintainer)\b/i,
    supported: (fs, _t, lf) => /\bmaintain/.test(lf) || hasKind(fs, "repo"),
  },
  {
    name: "contributed",
    re: /\b(?:contribut(?:ed|es|ing)|committed|authored)\b/i,
    supported: (fs, _t, lf) => /\b(?:contribut|commit|authored)/.test(lf) || hasKind(fs, "repo", "activity"),
  },
];

/** verbs asserting a measured change: need a numeric cited fact that mentions the same noun */
const CHANGE_VERBS =
  /\b(?:reduc(?:ed|es|ing)|increas(?:ed|es|ing)|improv(?:ed|es|ing)|boost(?:ed|s|ing)|grew|grow(?:n|ing)?|cut|decreas(?:ed|es|ing)|enhanc(?:ed|es|ing)|raised|lower(?:ed|ing)|doubled|tripled)\b/i;

const SECURITY_TERMS =
  /\b(?:security|cybersecurity|penetration|pentest\w*|vulnerabilit(?:y|ies)|exploit\w*|threats?|malware|encryption|owasp|red team)\b/i;
const SECURITY_IN_FACT =
  /\b(?:security|pentest|penetration|vulnerabilit|exploit|owasp|malware|crypto|encrypt)/;

/** promotional wording that no repository metadata can establish */
const HYPE =
  /\b(?:industry-standard|industry standard|best practices|robust|seamless(?:ly)?|high-performance|highly scalable|mission-critical|battle-tested|innovative)\b/i;

/** Deterministic check that action verbs / domain claims are backed by the cited facts. */
export function checkActions(text: string, cited: Fact[]): string[] {
  const reasons: string[] = [];
  const lf = factText(cited);
  for (const rule of VERB_RULES) {
    if (rule.re.test(text) && !rule.supported(cited, text, lf))
      reasons.push(`unsupported action "${rule.name}"`);
  }
  const cm = CHANGE_VERBS.exec(text);
  if (cm) {
    const verbStem = cm[0].toLowerCase().slice(0, 5);
    const nouns = objectWords(text, CHANGE_VERBS);
    const nounNumeric = cited.some(
      (f) =>
        numeric(f) &&
        nouns.some((n) =>
          norm(`${f.text} ${Object.keys(f.values ?? {}).join(" ")}`).includes(n.replace(/s$/, "")),
        ),
    );
    if (!lf.includes(verbStem) && !nounNumeric)
      reasons.push(`unsupported measured change "${cm[0].toLowerCase()}"`);
  }
  if (SECURITY_TERMS.test(text)) {
    const cats = skillCategories(cited);
    if (!SECURITY_IN_FACT.test(lf) && !cats.has("security") && !cats.has("role:security"))
      reasons.push("unsupported security claim");
  }
  const hype = text.match(HYPE);
  if (hype && !lf.includes(hype[0].toLowerCase()))
    reasons.push(`unsupported qualifier "${hype[0].toLowerCase()}"`);
  return reasons;
}

export function verifyClaim(claim: Claim, facts: Fact[]): Verdict {
  const reasons: string[] = [];
  const text = sanitizeControlChars(claim.text).trim();
  if (!text) return { ok: false, reasons: ["empty text"] };
  if (!Array.isArray(claim.cites) || claim.cites.length === 0)
    return { ok: false, reasons: ["no citations"] };

  const byId = new Map(facts.map((f) => [f.id, f]));
  const cited: Fact[] = [];
  for (const id of claim.cites) {
    const f = byId.get(id);
    if (!f) reasons.push(`unknown fact id ${id}`);
    else cited.push(f);
  }
  if (cited.length === 0) return { ok: false, reasons };

  const corpus = factCorpus(cited);

  for (const n of extractNumbers(text)) {
    if (!numberSupported(n, corpus.nums)) reasons.push(`unsupported number "${n.raw}"`);
  }

  const lower = norm(text);
  for (const p of extractProperNouns(text)) {
    const pl = p.toLowerCase();
    if (GENERIC_PROPER.has(pl)) continue;
    if (!hasTerm(corpus.lower, pl)) reasons.push(`unsupported name "${p}"`);
  }
  for (const term of TECH_TERMS) {
    if (hasTerm(lower, term) && !hasTerm(corpus.lower, term)) {
      // avoid double-reporting the same token already flagged as a proper noun
      const msg = `unsupported name "${term}"`;
      if (!reasons.some((r) => r.toLowerCase() === msg)) reasons.push(`unsupported technology "${term}"`);
    }
  }
  // "java" must not be satisfied by "javascript" (word boundary on [a-z0-9] handles it).

  for (const [name, inBullet, inFact] of SUPERLATIVE_FAMILIES) {
    if (inBullet.test(text) && !inFact.test(corpus.lower)) reasons.push(`unsupported claim "${name}"`);
  }

  // Job titles / roles: free text in repo descriptions is attacker-controlled, so only facts of
  // kind "role"/"title" (built by our own code) can support them.
  if (TITLE_RE.test(text)) {
    const trusted = factCorpus(cited.filter((f) => TRUSTED_TITLE_KINDS.has(f.kind)));
    const m = text.match(TITLE_RE_G) ?? [];
    for (const t of m) if (!hasTerm(trusted.lower, t)) reasons.push(`unsupported title "${t}"`);
  }

  reasons.push(...checkActions(text, cited));

  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function verifyBullets(bullets: Claim[], facts: Fact[]): ClaimVerdict[] {
  return bullets.map((claim) => ({ claim, ...verifyClaim(claim, facts) }));
}
