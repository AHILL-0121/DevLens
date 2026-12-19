/**
 * Job-description matching.
 *
 * - `extractRequirementsRuleBased(text)`: deterministic must/nice detection over taxonomy ids.
 *   An LLM extractor can later produce the same `Requirement[]` (skill ids validated against the
 *   taxonomy with `normalizeRequirements`) -- the interface is the seam.
 * - `matchProfileToRequirements(model, reqs, repos?)`: deterministic scoring. The code, never an
 *   LLM, computes the score.
 */
import type { GitHubRepo, JdMatchResult, Requirement, RequirementResult, SkillModel } from "@/types/profile";
import {
  findSkillsInText,
  getTaxonomySkill,
  lookupExact,
  relatedSkills,
  skillCredit,
  TAXONOMY,
} from "@/lib/skillModel";

const NICE_HEADER =
  /\b(nice[- ]to[- ]haves?|preferred|bonus|good to have|desirable|a plus|extra credit|would be great|optional)\b/i;
const MUST_HEADER =
  /\b(requirements?|must[- ]haves?|required|qualifications?|what you('|’)ll need|what we('|’)re looking for|you have|minimum)\b/i;
const NICE_INLINE =
  /\b(nice to have|preferred|bonus|is a plus|are a plus|a plus|plus|desirable|good to have|ideally|familiarity with)\b/i;
const MUST_INLINE =
  /\b(must|required|requires?|proficien(?:t|cy)|strong|solid|expert(?:ise)?|extensive|hands[- ]on)\b/i;
const YEARS_RE = /(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs?)/i;

/** Ambiguous short names that are only accepted in clearly technical JD contexts (case-sensitive). */
const JD_GO_RE = /(?:^|[,/(:]|\b(?:and|or|in|with|using|like)\s)\s*Go(?=\s*(?:[,/).;:]|$|\s(?:and|or)\b))/;

function splitUnits(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/\n+/)
    .flatMap((line) => (line.length > 280 ? line.split(/(?<=[.;])\s+/) : [line]))
    .map((l) => l.trim())
    .filter(Boolean);
}

export function extractRequirementsRuleBased(text: string): Requirement[] {
  const found = new Map<string, Requirement>();
  let section: "must" | "nice" = "must";
  for (const unit of splitUnits(text)) {
    const isHeader =
      unit.length < 60 &&
      /[:：]?$/.test(unit) &&
      !/[.,;]\s/.test(unit) &&
      findSkillsInText(unit).length === 0;
    if (isHeader) {
      if (NICE_HEADER.test(unit)) section = "nice";
      else if (MUST_HEADER.test(unit)) section = "must";
      continue;
    }
    const ids = new Set(findSkillsInText(unit));
    if (JD_GO_RE.test(unit)) ids.add("go");
    if (/\b(?:R programming|R language)\b/.test(unit)) ids.add("r");
    if (!ids.size) continue;
    let level: "must" | "nice" = section;
    if (NICE_INLINE.test(unit) && !MUST_INLINE.test(unit)) level = "nice";
    else if (MUST_INLINE.test(unit) && !NICE_INLINE.test(unit)) level = "must";
    const ym = YEARS_RE.exec(unit);
    const years = ym ? Number(ym[1]) : undefined;
    ids.forEach((id) => {
      const prev = found.get(id);
      const req: Requirement = { skill: id, level, raw: unit.slice(0, 160), ...(years ? { years } : {}) };
      if (!prev) found.set(id, req);
      else {
        if (req.level === "must") prev.level = "must"; // must wins
        if (years && (!prev.years || years > prev.years)) prev.years = years;
      }
    });
  }
  return Array.from(found.values());
}

/** Validate/normalise requirements from any extractor (e.g. an LLM): unknown skills are dropped. */
export function normalizeRequirements(
  reqs: Array<{ skill: string; level?: string; years?: number | null; raw?: string }>,
): Requirement[] {
  const out = new Map<string, Requirement>();
  for (const r of reqs) {
    const id = TAXONOMY.has(r.skill) ? r.skill : lookupExact(r.skill);
    if (!id) continue;
    const level = r.level === "nice" ? "nice" : "must";
    const prev = out.get(id);
    if (prev) {
      if (level === "must") prev.level = "must";
      continue;
    }
    out.set(id, {
      skill: id,
      level,
      ...(r.years ? { years: r.years } : {}),
      ...(r.raw ? { raw: r.raw } : {}),
    });
  }
  return Array.from(out.values());
}

function closestRepoFor(
  skillId: string,
  model: SkillModel,
  repos: GitHubRepo[] | undefined,
): RequirementResult["closestRepo"] {
  const target = getTaxonomySkill(skillId);
  if (!target) return null;
  const rel = new Set([...relatedSkills(skillId), ...target.parents]);
  const parentKids = new Set<string>();
  TAXONOMY.forEach((t) => {
    if (target.parents.some((p) => t.parents.includes(p)) && t.id !== skillId) parentKids.add(t.id);
  });
  let best: { name: string; score: number; reason: string } | null = null;
  for (const [repo, skills] of Object.entries(model.repoSkills)) {
    let score = 0;
    const why: string[] = [];
    for (const s of skills) {
      if (rel.has(s)) {
        score += 2;
        why.push(getTaxonomySkill(s)?.name ?? s);
      } else if (parentKids.has(s)) {
        score += 1;
        why.push(getTaxonomySkill(s)?.name ?? s);
      } else if (getTaxonomySkill(s)?.category === target.category && s !== skillId) score += 0.25;
    }
    if (score > 0 && (!best || score > best.score || (score === best.score && repo < best.name))) {
      best = {
        name: repo,
        score,
        reason: why.length ? `already uses ${why.slice(0, 3).join(", ")}` : `same area (${target.category})`,
      };
    }
  }
  if (!best) return null;
  const url = repos?.find((r) => r.name === best!.name)?.html_url;
  return { name: best.name, ...(url ? { url } : {}), reason: best.reason };
}

const MUST_WEIGHT = 3;
const NICE_WEIGHT = 1;

export function matchProfileToRequirements(
  model: SkillModel,
  requirements: Requirement[],
  repos?: GitHubRepo[],
): JdMatchResult {
  const index = new Map(model.skills.map((s) => [s.id, s] as const));
  const have: RequirementResult[] = [];
  const adjacent: RequirementResult[] = [];
  const gap: RequirementResult[] = [];
  let earned = 0;
  let total = 0;
  let mustEarned = 0,
    mustTotal = 0,
    niceEarned = 0,
    niceTotal = 0;

  for (const requirement of requirements) {
    const entry = index.get(requirement.skill);
    const { credit, status } = skillCredit(entry);
    const w = requirement.level === "must" ? MUST_WEIGHT : NICE_WEIGHT;
    total += w;
    earned += w * credit;
    if (requirement.level === "must") {
      mustTotal += w;
      mustEarned += w * credit;
    } else {
      niceTotal += w;
      niceEarned += w * credit;
    }

    let evidenceYears: number | undefined;
    if (entry?.firstSeen && entry.lastSeen && entry.kind !== "adjacent") {
      evidenceYears = +Math.max(
        0,
        (Date.parse(entry.lastSeen) - Date.parse(entry.firstSeen)) / (365.25 * 24 * 3600 * 1000),
      ).toFixed(1);
    }
    const result: RequirementResult = {
      requirement,
      skillName: getTaxonomySkill(requirement.skill)?.name ?? requirement.skill,
      status,
      credit,
      proficiency: entry && entry.kind !== "adjacent" ? entry.proficiency : 0,
      evidence: entry?.evidence ?? [],
      via: entry?.kind === "adjacent" ? entry.via : undefined,
      closestRepo: status === "have" ? undefined : closestRepoFor(requirement.skill, model, repos),
      evidenceYears,
      yearsShortfall: Boolean(
        requirement.years &&
        status === "have" &&
        evidenceYears !== undefined &&
        evidenceYears < requirement.years,
      ),
    };
    (status === "have" ? have : status === "adjacent" ? adjacent : gap).push(result);
  }
  const byWeight = (a: RequirementResult, b: RequirementResult) =>
    (a.requirement.level === b.requirement.level ? 0 : a.requirement.level === "must" ? -1 : 1) ||
    b.credit - a.credit;
  have.sort(byWeight);
  adjacent.sort(byWeight);
  gap.sort(byWeight);
  return {
    score: total ? Math.max(0, Math.min(100, Math.round((100 * earned) / total))) : 0,
    have,
    adjacent,
    gap,
    mustCoverage: mustTotal ? +(mustEarned / mustTotal).toFixed(2) : 0,
    niceCoverage: niceTotal ? +(niceEarned / niceTotal).toFixed(2) : 0,
    requirementCount: requirements.length,
  };
}
