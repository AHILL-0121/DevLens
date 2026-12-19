/**
 * The ONLY file that knows the shape of the analysis report.
 * Components consume `ReportViewModel`; this maps both the legacy API shape
 * (user / analysis / roles / insights / atsScore) and the planned one
 * (profileStrength, skills[].evidence, insights.bullets[].cites, facts, contributions).
 * Every field is optional so a missing section simply does not render.
 */

export interface VmStat {
  label: string;
  value: number;
  detail?: string;
}
export interface VmComponent {
  name: string;
  points: number;
  max: number;
  explanation?: string;
}
export interface VmStrength {
  total: number;
  max: number;
  rubricVersion?: string;
  components: VmComponent[];
  /** True when the number comes from the old heuristic, not the evidence-based rubric. */
  legacy?: boolean;
  note?: string;
}
export interface VmLanguage {
  name: string;
  pct: number;
}
export interface VmDay {
  date: string;
  count: number;
}
export interface VmHeatmap {
  days: VmDay[];
  activeDays?: number;
  longestStreak?: number;
}
export interface VmHygiene {
  label: string;
  ok: boolean;
}
export interface VmRepo {
  name: string;
  url?: string;
  description?: string | null;
  stars: number;
  language?: string | null;
  pushedAt?: string;
  hygiene?: VmHygiene[];
  fixFirst?: string;
}
export interface VmCite {
  label: string;
  url?: string;
}
export interface VmBullet {
  text: string;
  cites: VmCite[];
  /** Who wrote this line, when the API says. Undefined means unknown. */
  source?: "llm" | "template";
}
export interface VmProfileReadme {
  repoName: string;
  /** null = could not be checked */
  exists: boolean | null;
  suggestions: string[];
}
export interface VmPinned {
  name: string;
  url?: string;
  reason: string;
}
export interface VmSkill {
  name: string;
  proficiency?: string | number;
  evidence: string[];
}
export interface VmMove {
  text: string;
  points?: number;
}
export interface VmSeniority {
  range: string;
  reasons: string[];
  /** 0..1 (a label from the API is mapped: low .25, medium .55, high .85) */
  confidence: number;
  confidenceLabel?: "low" | "medium" | "high";
}
export interface VmDoctorItem {
  repo: string;
  missing: { item: string; points?: number }[];
  expectedPoints?: number;
}
export interface ReportViewModel {
  login: string;
  name?: string;
  bio?: string;
  location?: string;
  website?: string;
  avatarUrl?: string;
  profileUrl: string;
  memberSince?: string;
  generatedAt?: string;
  stats?: VmStat[];
  strength?: VmStrength;
  languages?: VmLanguage[];
  /** What the language percentages measure, e.g. "by bytes" or "share of repos". */
  languagesBasis?: string;
  heatmap?: VmHeatmap;
  repos?: VmRepo[];
  skills?: VmSkill[];
  bullets?: VmBullet[];
  headline?: string;
  /** "llm" only when a model really wrote the text. Anything else is labelled as template output. */
  insightMode: "llm" | "template";
  model?: string;
  leftOut?: string[];
  /** True when template lines were added to top up a short model answer. */
  toppedUp?: boolean;
  profileReadme?: VmProfileReadme;
  pinnedSuggestions?: VmPinned[];
  moves?: VmMove[];
  reachable?: number;
  seniority?: VmSeniority;
  repoDoctor?: VmDoctorItem[];
  about?: string;
  roadmap?: string[];
  facts?: string[];
  notes?: string[];
  summary: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function mapStrength(r: Obj): VmStrength | undefined {
  const ps = r.profileStrength;
  if (isObj(ps)) {
    const components = arr(ps.components)
      .filter(isObj)
      .map((c) => ({
        name: str(c.name) ?? "Component",
        points: num(c.points) ?? 0,
        max: num(c.max) ?? 0,
        explanation: str(c.explanation),
      }));
    const total = num(ps.total);
    if (total !== undefined) {
      return { total, max: num(ps.max) ?? 100, rubricVersion: str(ps.rubricVersion), components };
    }
  }
  const ats = r.atsScore;
  if (isObj(ats) && num(ats.total) !== undefined) {
    const parts: Array<[string, string, number]> = [
      ["Keywords", "keywords", 25],
      ["Profile completeness", "formatting", 20],
      ["Experience", "experience", 25],
      ["Skills", "skills", 15],
      ["Impact", "impact", 15],
    ];
    return {
      total: ats.total as number,
      max: 100,
      legacy: true,
      rubricVersion: "legacy heuristic",
      components: parts
        .filter(([, k]) => num(ats[k]) !== undefined)
        .map(([name, k, max]) => ({ name, points: ats[k] as number, max })),
      note: "Legacy heuristic score. It is not an evidence-based rubric and not an applicant-tracking-system score.",
    };
  }
  return undefined;
}

function mapHeatmap(r: Obj): VmHeatmap | undefined {
  const src = r.contributions ?? r.heatmap ?? (isObj(r.activity) ? r.activity : undefined);
  if (!isObj(src)) return undefined;
  let days: VmDay[] = [];
  const raw = src.days ?? src.calendar;
  if (Array.isArray(raw)) {
    days = raw
      .filter(isObj)
      .map((d) => ({ date: str(d.date) ?? "", count: num(d.count) ?? num(d.contributionCount) ?? 0 }));
  } else if (Array.isArray(src.weeks)) {
    for (const w of src.weeks) {
      const list = isObj(w) ? arr(w.days ?? w.contributionDays) : arr(w);
      for (const d of list) {
        if (isObj(d))
          days.push({ date: str(d.date) ?? "", count: num(d.count) ?? num(d.contributionCount) ?? 0 });
      }
    }
  }
  if (days.length === 0) return undefined;
  return { days, activeDays: num(src.activeDays), longestStreak: num(src.longestStreak) };
}

function mapRepos(r: Obj): VmRepo[] | undefined {
  const rawTop = isObj(r.analysis) ? arr(r.analysis.topRepos) : [];
  const raw = arr(r.repos).length ? arr(r.repos) : rawTop;
  const out = raw.filter(isObj).map((x): VmRepo => {
    const hy = isObj(x.hygiene) ? x.hygiene : undefined;
    const hygiene: VmHygiene[] | undefined = Array.isArray(x.hygiene)
      ? (x.hygiene as unknown[])
          .filter(isObj)
          .map((h) => ({ label: str(h.label) ?? str(h.name) ?? "check", ok: !!(h.ok ?? h.present) }))
      : hy
        ? Object.entries(hy)
            .filter(([, v]) => typeof v === "boolean")
            .map(([k, v]) => ({ label: k, ok: v as boolean }))
        : undefined;
    return {
      name: str(x.name) ?? "repo",
      url: str(x.url) ?? str(x.html_url),
      description: str(x.description) ?? null,
      stars: num(x.stars) ?? num(x.stargazers_count) ?? 0,
      language: str(x.language) ?? null,
      pushedAt: str(x.pushedAt) ?? str(x.pushed_at) ?? str(x.updated_at),
      hygiene: hygiene && hygiene.length ? hygiene : undefined,
      fixFirst: str(x.fixFirst),
    };
  });
  return out.length ? out : undefined;
}

function mapBullets(ins: Obj | undefined): VmBullet[] | undefined {
  if (!ins) return undefined;
  const nb = arr(ins.bullets).filter(isObj);
  if (nb.length) {
    return nb
      .map((b) => ({
        text: str(b.text) ?? "",
        source: b.source === "llm" || b.source === "template" ? (b.source as "llm" | "template") : undefined,
        cites: arr(b.cites).map((c): VmCite => {
          if (typeof c === "string") return { label: c };
          if (isObj(c))
            return { label: str(c.label) ?? str(c.repo) ?? str(c.text) ?? "source", url: str(c.url) };
          return { label: "source" };
        }),
      }))
      .filter((b) => b.text);
  }
  const legacy = arr(ins.resumeBullets).filter((b): b is string => typeof b === "string");
  return legacy.length ? legacy.map((text) => ({ text, cites: [] })) : undefined;
}

function mapProfileReadme(v: unknown): VmProfileReadme | undefined {
  if (!isObj(v)) return undefined;
  const repoName = str(v.repoName);
  if (!repoName || (typeof v.exists !== "boolean" && v.exists !== null)) return undefined;
  const suggestions = arr(v.suggestions)
    .map((x) => (typeof x === "string" ? x : isObj(x) ? (str(x.text) ?? "") : ""))
    .filter(Boolean);
  if (v.exists && suggestions.length === 0) return undefined;
  return { repoName, exists: v.exists as boolean | null, suggestions };
}

function mapPinned(v: unknown): VmPinned[] | undefined {
  const out = arr(v)
    .filter(isObj)
    .map((p) => ({ name: str(p.name) ?? "", url: str(p.url), reason: str(p.reason) ?? "" }))
    .filter((p) => p.name);
  return out.length ? out : undefined;
}

export function toViewModel(apiReport: unknown): ReportViewModel {
  const r: Obj = isObj(apiReport) ? apiReport : {};
  const user: Obj = isObj(r.user) ? r.user : {};
  const analysis: Obj = isObj(r.analysis) ? r.analysis : {};
  const insights: Obj | undefined = isObj(r.insights) ? r.insights : undefined;

  const login = str(user.login) ?? str(r.login) ?? "unknown";
  const name = str(user.name) ?? str(r.name);
  const strength = mapStrength(r);

  // stats: prefer explicit `stats`, otherwise derive only what the legacy shape really contains
  let stats: VmStat[] | undefined;
  const rawStats = arr(r.stats).filter(isObj);
  if (rawStats.length) {
    stats = rawStats
      .map((s) => ({ label: str(s.label) ?? "", value: num(s.value) ?? 0, detail: str(s.detail) }))
      .filter((s) => s.label);
  } else {
    const s: VmStat[] = [];
    const repos = num(analysis.totalRepos) ?? num(user.public_repos);
    if (repos !== undefined) s.push({ label: "Public repos", value: repos });
    const stars = num(analysis.totalStars);
    if (stars !== undefined) s.push({ label: "Stars received", value: stars });
    const recent = num(analysis.recentActivity);
    if (recent !== undefined) s.push({ label: "Repos pushed, 6 mo", value: recent });
    const fol = num(user.followers);
    if (fol !== undefined) s.push({ label: "Followers", value: fol });
    stats = s.length ? s : undefined;
  }

  // languages
  let languages: VmLanguage[] | undefined;
  const rawLang = arr(r.languages).filter(isObj);
  if (rawLang.length) {
    languages = rawLang.map((l) => ({ name: str(l.name) ?? "?", pct: num(l.pct) ?? num(l.percent) ?? 0 }));
  } else if (isObj(analysis.languageDistribution)) {
    languages = Object.entries(analysis.languageDistribution)
      .filter(([, v]) => typeof v === "number" && (v as number) > 0)
      .map(([name, v]) => ({ name, pct: v as number }))
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 8);
  }
  if (languages && !languages.length) languages = undefined;

  // skills with evidence
  const skills = arr(r.skills)
    .filter(isObj)
    .map((s): VmSkill => ({
      name: str(s.name) ?? "",
      proficiency:
        typeof s.proficiency === "number" || typeof s.proficiency === "string" ? s.proficiency : undefined,
      evidence: arr(s.evidence)
        .map((e) => (typeof e === "string" ? e : isObj(e) ? (str(e.text) ?? str(e.repo) ?? "") : ""))
        .filter(Boolean),
    }))
    .filter((s) => s.name);

  // next moves
  let moves: VmMove[] | undefined;
  const rawMoves = arr(r.nextMoves).length
    ? arr(r.nextMoves)
    : arr(isObj(r.profileStrength) ? r.profileStrength.nextMoves : undefined);
  if (rawMoves.length) {
    moves = rawMoves
      .map((m) =>
        typeof m === "string"
          ? { text: m }
          : isObj(m)
            ? { text: str(m.text) ?? "", points: num(m.points) ?? num(m.gain) }
            : { text: "" },
      )
      .filter((m) => m.text);
  } else if (isObj(r.atsScore) && arr(r.atsScore.recommendations).length) {
    moves = arr(r.atsScore.recommendations)
      .filter((x): x is string => typeof x === "string")
      .map((text) => ({ text }));
  }
  if (moves && !moves.length) moves = undefined;
  const gains = moves?.reduce((a, m) => a + (m.points ?? 0), 0) ?? 0;
  const apiReachable = num(r.reachable);
  const reachable =
    strength && apiReachable !== undefined && apiReachable > strength.total
      ? Math.min(strength.max, apiReachable)
      : strength && gains > 0
        ? Math.min(strength.max, strength.total + gains)
        : undefined;

  let seniority: VmSeniority | undefined;
  if (isObj(r.seniority) && str(r.seniority.range)) {
    const rc = r.seniority.confidence;
    const label = rc === "low" || rc === "medium" || rc === "high" ? rc : undefined;
    const conf = label ? { low: 0.25, medium: 0.55, high: 0.85 }[label] : (num(rc) ?? 0);
    seniority = {
      range: str(r.seniority.range) as string,
      reasons: arr(r.seniority.reasons).filter((x): x is string => typeof x === "string" && !!x.trim()),
      confidence: Math.max(0, Math.min(1, conf > 1 ? conf / 100 : conf)),
      confidenceLabel: label,
    };
  }
  const repoDoctor = arr(r.repoDoctor)
    .filter(isObj)
    .map((d): VmDoctorItem => ({
      repo: str(d.name) ?? str(d.repo) ?? "repo",
      missing: arr(d.missing)
        .filter(isObj)
        .map((m) => ({ item: str(m.action) ?? str(m.label) ?? str(m.item) ?? "", points: num(m.points) }))
        .filter((m) => m.item),
      expectedPoints: num(d.expectedPointsAll) ?? num(d.expectedPoints),
    }))
    .filter((d) => d.missing.length > 0);
  const about = str(insights?.about);
  const roadmap = arr(insights?.roadmap)
    .map((x) => (typeof x === "string" ? x : isObj(x) ? (str(x.text) ?? "") : ""))
    .filter(Boolean);
  const notes = arr(r.notes).filter((x): x is string => typeof x === "string" && !!x.trim());

  const mode = insights && (insights.mode === "llm" || r.mode === "llm") ? "llm" : "template";
  const bullets = mapBullets(insights);
  const leftOut = arr(insights?.leftOut ?? r.leftOut).filter((x): x is string => typeof x === "string");
  const facts = arr(r.facts)
    .map((f) => (typeof f === "string" ? f : isObj(f) ? (str(f.text) ?? "") : ""))
    .filter(Boolean);

  const repos = mapRepos(r);
  const topRepo = repos?.slice().sort((a, b) => b.stars - a.stars)[0];
  const summary = [
    `${name ?? login} (@${login})`,
    strength
      ? `${strength.total}/${strength.max} profile strength${strength.legacy ? " (legacy heuristic)" : ""}`
      : undefined,
    topRepo && topRepo.stars > 0 ? `top repo ${topRepo.name} (${topRepo.stars} stars)` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    login,
    name,
    bio: str(user.bio),
    location: str(user.location),
    website: str(user.blog),
    avatarUrl: str(user.avatar_url) ?? str(user.avatarUrl),
    profileUrl: `https://github.com/${login}`,
    memberSince: str(user.created_at),
    generatedAt: str(r.generatedAt),
    stats,
    strength,
    languages,
    languagesBasis: rawLang.length
      ? (str(r.languagesBasis) ?? "by bytes")
      : languages
        ? "share of repos"
        : undefined,
    heatmap: mapHeatmap(r),
    repos,
    skills: skills.length ? skills : undefined,
    bullets: bullets && bullets.length ? bullets : undefined,
    headline: str(insights?.linkedinHeadline),
    insightMode: mode,
    model: str(insights?.model) ?? str(r.model),
    leftOut: leftOut.length ? leftOut : undefined,
    toppedUp: insights?.toppedUp === true || (num(insights?.toppedUp) ?? 0) > 0 ? true : undefined,
    profileReadme: mapProfileReadme(r.profileReadme),
    pinnedSuggestions: mapPinned(r.pinnedSuggestions),
    moves,
    reachable,
    seniority,
    repoDoctor: repoDoctor.length ? repoDoctor : undefined,
    about,
    roadmap: roadmap.length ? roadmap : undefined,
    notes: notes.length ? notes : undefined,
    facts: facts.length ? facts : undefined,
    summary,
  };
}
