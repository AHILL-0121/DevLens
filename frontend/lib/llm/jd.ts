import { z } from "zod";
import { getLlm, type LlmClient } from "../llm";
import { loadPrompt, sanitizeUntrusted, dataBlock } from "./prompts";

export const JD_PROMPT_VERSION = "jd.v1";

export interface JdRequirement {
  skill: string;
  level: "must" | "nice";
  years?: number;
}

const ReqSchema = z.object({
  requirements: z
    .array(
      z.object({
        skill: z.string().min(1).max(60),
        level: z.enum(["must", "nice"]),
        years: z.number().min(0).max(40).nullable().optional(),
      }),
    )
    .max(40),
});

/**
 * LLM extracts requirement strings only. The engine maps skill strings to taxonomy ids and scores
 * deterministically. Throws LlmError when the model is unavailable; callers should fall back to
 * keyword matching against the taxonomy.
 */
export async function extractRequirementsLLM(
  text: string,
  opts: { client?: LlmClient } = {},
): Promise<JdRequirement[]> {
  const client = opts.client ?? getLlm();
  const jd = sanitizeUntrusted(text, 8000);
  const res = await client.json({
    task: "jd",
    system: loadPrompt("jd.v1.md", JD_PROMPT_VERSION),
    user: dataBlock("job_description", jd),
    schema: ReqSchema,
    schemaName: "jd_requirements",
    reasoningEffort: "low",
    temperature: 0,
    maxTokens: 1500,
  });
  const seen = new Set<string>();
  const out: JdRequirement[] = [];
  for (const r of res.data.requirements) {
    const key = r.skill.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ skill: r.skill.trim(), level: r.level, ...(r.years != null ? { years: r.years } : {}) });
  }
  return out;
}
