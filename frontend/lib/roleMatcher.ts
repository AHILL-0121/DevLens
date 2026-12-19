/**
 * Role matching: roles are DATA (data/roles/*.json), scoring is deterministic and driven by the
 * skill model. No substring matching anywhere (fixes C-01 / C-02).
 *
 * Requirement = a single taxonomy id or an any-of group (`skills`), with a weight.
 * Score = 100 * (0.75 * weighted must credit + 0.25 * weighted nice credit).
 * Credit per requirement = best credit over its skills; held proficiency 1..4 -> 0.4/0.75/1/1,
 * adjacent skills give a capped partial credit (<= 0.3) and are reported as "adjacent".
 */
import backend from "@/data/roles/backend.json";
import frontend from "@/data/roles/frontend.json";
import dataMl from "@/data/roles/data-ml.json";
import devops from "@/data/roles/devops.json";
import security from "@/data/roles/security.json";
import mobile from "@/data/roles/mobile.json";
import type {
  RoleAnalysis,
  RoleDefinition,
  RoleMatch,
  RoleRequirementDef,
  RoleRequirementResult,
  SkillEntry,
  SkillModel,
} from "@/types/profile";
import { getTaxonomySkill, heldSkills, skillCredit, skillModelFromNames } from "@/lib/skillModel";

export const ROLES: RoleDefinition[] = [
  backend,
  frontend,
  dataMl,
  devops,
  security,
  mobile,
] as RoleDefinition[];

export function getRole(id: string): RoleDefinition | undefined {
  return ROLES.find((r) => r.id === id);
}

const MUST_SHARE = 0.75;

function evalRequirement(
  def: RoleRequirementDef,
  level: "must" | "nice",
  index: Map<string, SkillEntry>,
): RoleRequirementResult {
  const ids = def.skills ?? (def.skill ? [def.skill] : []);
  let best: { credit: number; status: "have" | "adjacent" | "gap"; entry?: SkillEntry } = {
    credit: 0,
    status: "gap",
  };
  for (const id of ids) {
    const entry = index.get(id);
    const c = skillCredit(entry);
    // prefer higher credit; on ties prefer "have" over "adjacent"
    if (
      c.credit > best.credit ||
      (c.credit === best.credit && c.status === "have" && best.status !== "have")
    ) {
      best = { ...c, entry };
    }
  }
  const label =
    ids.length === 1
      ? (getTaxonomySkill(ids[0])?.name ?? ids[0])
      : ids
          .map((i) => getTaxonomySkill(i)?.name ?? i)
          .slice(0, 4)
          .join(" / ") + (ids.length > 4 ? " / …" : "");
  return {
    label,
    skillIds: ids,
    level,
    weight: def.weight,
    credit: best.credit,
    status: best.status,
    matchedSkill: best.entry?.name,
    proficiency: best.entry && best.entry.kind !== "adjacent" ? best.entry.proficiency : undefined,
  };
}

export function scoreRole(role: RoleDefinition, model: SkillModel): RoleMatch {
  const index = new Map(model.skills.map((s) => [s.id, s] as const));
  const must = role.must.map((d) => evalRequirement(d, "must", index));
  const nice = role.nice.map((d) => evalRequirement(d, "nice", index));
  const wsum = (l: RoleRequirementResult[]) => l.reduce((a, r) => a + r.weight, 0) || 1;
  const csum = (l: RoleRequirementResult[]) => l.reduce((a, r) => a + r.weight * r.credit, 0);
  const raw = 100 * (MUST_SHARE * (csum(must) / wsum(must)) + (1 - MUST_SHARE) * (csum(nice) / wsum(nice)));
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const all = [...must, ...nice];
  const held = heldSkills(model);
  const confidence = held.length
    ? +Math.min(1, held.reduce((a, s) => a + s.confidence, 0) / Math.max(4, held.length)).toFixed(2)
    : 0;
  return {
    role: role.name,
    roleId: role.id,
    matchPercentage: score,
    score,
    matched: all.filter((r) => r.status === "have").map((r) => r.matchedSkill ?? r.label),
    adjacent: all.filter((r) => r.status === "adjacent").map((r) => r.label),
    missing: all.filter((r) => r.status === "gap").map((r) => r.label),
    breakdown: all,
    confidence,
    insufficientEvidence: held.length < 3,
  };
}

/** All roles scored and sorted best-first (stable: ties broken by role id). */
export function rankRoles(model: SkillModel): RoleMatch[] {
  return ROLES.map((r) => scoreRole(r, model)).sort(
    (a, b) => b.score - a.score || (a.roleId ?? "").localeCompare(b.roleId ?? ""),
  );
}

/**
 * Preferred: matchRoles(skillModel). Legacy: matchRoles(techStack, topLanguages) with plain
 * names (resolved through exact alias lookup only).
 */
export function matchRoles(modelOrStack: SkillModel | string[], topLanguages: string[] = []): RoleAnalysis {
  const model = Array.isArray(modelOrStack)
    ? skillModelFromNames([...modelOrStack, ...topLanguages])
    : modelOrStack;
  const out: RoleAnalysis = {};
  for (const r of ROLES) out[r.id] = scoreRole(r, model);
  return out;
}

export function generateRoleRecommendations(analysis: RoleAnalysis): {
  bestMatch: string;
  bestMatchId: string;
  recommendations: string[];
} {
  const sorted = Object.entries(analysis).sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]));
  const [bestId, best] = sorted[0] ?? ["", undefined];
  if (!best) return { bestMatch: "", bestMatchId: "", recommendations: [] };
  const recs: string[] = [];
  if (best.score < 30) {
    recs.push(
      "Evidence is thin for every role so far; pick one direction and build 2-3 focused projects in it.",
    );
  }
  const gaps = (best.breakdown ?? [])
    .filter((r) => r.status === "gap")
    .sort((a, b) => (a.level === b.level ? b.weight - a.weight : a.level === "must" ? -1 : 1));
  for (const g of gaps.slice(0, 4)) {
    recs.push(
      `${g.level === "must" ? "Core gap" : "Nice to have"} for ${best.role}: ${g.label}. Ship a small project that uses it.`,
    );
  }
  const adj = best.adjacent ?? [];
  if (adj.length)
    recs.push(`You have adjacent experience that shortens the path to: ${adj.slice(0, 3).join(", ")}.`);
  return { bestMatch: best.role, bestMatchId: bestId, recommendations: recs.slice(0, 5) };
}
