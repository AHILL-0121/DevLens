/**
 * Glue between the deterministic engine (github -> analyzer -> facts) and the LLM layer.
 * Server-only. Owns the per-username analysis cache so repeated lookups do not spend GitHub quota.
 */
import { fetchGitHubData } from "@/lib/github";
import { analyzeProfile, type FullAnalysis } from "@/lib/analyzer";
import { rankRoles } from "@/lib/roleMatcher";
import { estimateSeniority, type Seniority } from "@/lib/seniority";
import { buildFactSheet, type FactSheet } from "@/lib/facts";
import type { Fact as LlmFact } from "@/lib/insights";
import type { GitHubData } from "@/types/profile";

export interface AnalysisBundle {
  data: GitHubData;
  full: FullAnalysis;
  sheet: FactSheet;
  seniority: Seniority;
  generatedAt: string;
}

const TTL_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 200;
const cache = new Map<string, { at: number; bundle: AnalysisBundle }>();

export async function runAnalysis(username: string): Promise<AnalysisBundle> {
  const key = username.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.bundle;

  const data = await fetchGitHubData(username);
  const full = analyzeProfile(data);
  const seniority = estimateSeniority({
    user: data.user,
    repos: data.repos,
    skillModel: full.skillModel,
    contributions: data.contributions,
    coverage: full.strength.coverage,
  });
  const sheet = buildFactSheet({
    user: data.user,
    analysis: full.analysis,
    skillModel: full.skillModel,
    roles: rankRoles(full.skillModel),
    strength: full.strength,
    repos: full.analyzedRepos,
    seniority,
  });
  const bundle: AnalysisBundle = { data, full, sheet, seniority, generatedAt: new Date().toISOString() };

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), bundle });
  return bundle;
}

/** Engine facts -> the shape lib/insights.ts expects. */
export function toLlmFacts(sheet: FactSheet): LlmFact[] {
  return sheet.facts.map((f) => ({
    id: f.id,
    text: f.text,
    // the roadmap generator keys on gap | hygiene | risk; engine "caveat" facts describe missing data
    kind: f.kind === "caveat" ? "risk" : f.kind,
    values: f.values,
    source: f.sources[0]?.repo ?? f.sources[0]?.url,
  }));
}
