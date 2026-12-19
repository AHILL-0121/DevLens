/**
 * LLM-as-judge for generated insights. The judge MUST be a different model than the generator
 * (self-grading is biased). Scores are advisory: they feed evals, never gate user-facing output
 * (the deterministic verifier does that).
 */
import { z } from "zod";
import type { createLlmClient } from "../llm";
import type { Fact, InsightClaim } from "../insights";
import { dataBlock, loadPrompt, sanitizeUntrusted } from "./prompts";

export const JUDGE_PROMPT_VERSION = "judge.v1";
/** UNCONFIRMED model id: checked against Groq's model list by nobody yet. Override with LLM_JUDGE_MODEL. */
export const DEFAULT_JUDGE_MODEL = "openai/gpt-oss-20b";
export const RUBRIC_VERSION = "judge-rubric-1";

const Score = z.number().int().min(1).max(5);
export const JudgeSchema = z.object({
  specificity: Score,
  truthfulness: Score,
  tone: Score,
  issues: z.array(z.string().max(300)).max(8).default([]),
});
export type JudgeScore = z.infer<typeof JudgeSchema>;

export interface JudgeAggregate {
  n: number;
  specificity: number;
  truthfulness: number;
  tone: number;
  overall: number;
  /** share of samples scoring >= 4 on truthfulness */
  truthfulPassRate: number;
}

export function judgeModelId(env: NodeJS.ProcessEnv = process.env): string {
  return env.LLM_JUDGE_MODEL || DEFAULT_JUDGE_MODEL;
}

export function assertDifferentModel(generator: string, judge: string): void {
  if (generator.trim().toLowerCase() === judge.trim().toLowerCase()) {
    throw new Error(`Judge model must differ from the generator model (both are "${generator}").`);
  }
}

export function buildJudgeInput(facts: Fact[], claims: InsightClaim[]): string {
  const sheet = facts.map((f) => `${f.id} [${f.kind}] ${sanitizeUntrusted(f.text, 300)}`).join("\n");
  const text = claims
    .map((c, i) => `${i + 1}. ${sanitizeUntrusted(c.text, 400)} (cites ${c.cites.join(",")})`)
    .join("\n");
  return [dataBlock("fact_sheet", sheet), dataBlock("candidate_bullets", text)].join("\n");
}

/** Parses raw model text defensively: strips code fences, finds the first JSON object. */
export function parseJudgeResponse(raw: string): JudgeScore | null {
  const stripped = raw.replace(/```(?:json)?/gi, "").trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const r = JudgeSchema.safeParse(JSON.parse(stripped.slice(start, end + 1)));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export function aggregateScores(scores: JudgeScore[]): JudgeAggregate {
  const n = scores.length;
  if (n === 0) return { n: 0, specificity: 0, truthfulness: 0, tone: 0, overall: 0, truthfulPassRate: 0 };
  const mean = (k: "specificity" | "truthfulness" | "tone") => scores.reduce((a, s) => a + s[k], 0) / n;
  const specificity = mean("specificity");
  const truthfulness = mean("truthfulness");
  const tone = mean("tone");
  // truthfulness counts double: a fluent but invented bullet must not average out
  const overall = (specificity + 2 * truthfulness + tone) / 4;
  return {
    n,
    specificity: +specificity.toFixed(3),
    truthfulness: +truthfulness.toFixed(3),
    tone: +tone.toFixed(3),
    overall: +overall.toFixed(3),
    truthfulPassRate: scores.filter((s) => s.truthfulness >= 4).length / n,
  };
}

export async function judgeInsights(
  client: ReturnType<typeof createLlmClient>,
  facts: Fact[],
  claims: InsightClaim[],
  generatorModel: string,
): Promise<JudgeScore> {
  assertDifferentModel(generatorModel, client.model);
  const res = await client.json({
    task: "judge",
    system: loadPrompt("judge.v1.md", JUDGE_PROMPT_VERSION),
    user: buildJudgeInput(facts, claims),
    schema: JudgeSchema,
    schemaName: "judge",
    reasoningEffort: "low",
    temperature: 0,
    maxTokens: 600,
  });
  return res.data;
}
