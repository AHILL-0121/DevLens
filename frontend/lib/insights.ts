import { z } from "zod";
import { getLlm, isLlmConfigured, type LlmClient } from "./llm";
import { cacheKey, getLlmCache, type LlmCache } from "./llmCache";
import { loadPrompt, sanitizeUntrusted, dataBlock } from "./llm/prompts";
import { verifyClaim, type Claim } from "./verifier";

export const PROMPT_VERSION = "insights.v3";

/** Input contract (the engine's lib/facts.ts must produce this shape). */
export interface Fact {
  id: string; // "F1", "F2", ...
  text: string; // one self-contained sentence stating a verifiable fact
  kind: string; // e.g. "language", "repo", "activity", "gap", "hygiene"
  values?: Record<string, number | string>;
  source?: string; // repo name or url
}
export type FactSheet = Fact[];

export interface InsightClaim extends Claim {
  /** Where a resume bullet came from. Set on resume bullets only. */
  source?: "llm" | "template";
}

export interface Insights {
  username: string;
  mode: "llm" | "template";
  model: string; // "template" when mode is template
  promptVersion: string;
  resumeBullets: InsightClaim[];
  linkedinHeadline: InsightClaim;
  about: InsightClaim;
  roadmap: InsightClaim[];
  droppedClaims: number;
  /** Number of verified template bullets added because too few LLM bullets survived verification. */
  toppedUp: number;
  fallbackReason?: string;
  cached?: boolean;
}

const ClaimSchema = z.object({
  text: z.string().min(1).max(400),
  cites: z
    .array(z.string().regex(/^F\d+$/))
    .min(1)
    .max(8),
});
const OutSchema = z.object({
  resumeBullets: z.array(ClaimSchema).min(1).max(8),
  headline: ClaimSchema,
  about: ClaimSchema,
  roadmap: z.array(ClaimSchema).max(6),
});

export const MIN_BULLETS = 3;

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Add verified template bullets to the surviving LLM bullets until MIN_BULLETS is reached.
 * A template bullet is skipped when its text duplicates a kept bullet or when every fact it cites is
 * already cited by a kept bullet (it would restate the same fact). Every added bullet is re-verified.
 */
export function topUpBullets(kept: InsightClaim[], facts: FactSheet, min = MIN_BULLETS) {
  const out = kept.slice();
  const seenText = new Set(out.map((b) => norm(b.text)));
  const seenCites = new Set(out.flatMap((b) => b.cites));
  let added = 0;
  const pool = pickBullets(
    bulletCandidates(facts).filter((c) => verifyClaim(c.claim, facts).ok),
    8,
  );
  for (const b of pool) {
    if (out.length >= min) break;
    if (seenText.has(norm(b.text))) continue;
    if (b.cites.every((id) => seenCites.has(id))) continue;
    if (!verifyClaim(b, facts).ok) continue;
    out.push({ ...b, source: "template" });
    seenText.add(norm(b.text));
    b.cites.forEach((id) => seenCites.add(id));
    added++;
  }
  return { bullets: out, added };
}
const MAX_FACTS = 60;

export function sanitizeFacts(facts: FactSheet): FactSheet {
  return facts.slice(0, MAX_FACTS).map((f) => ({
    ...f,
    text: sanitizeUntrusted(f.text, 300),
    source: f.source ? sanitizeUntrusted(f.source, 100) : undefined,
  }));
}

function renderFacts(facts: FactSheet): string {
  return facts.map((f) => `${f.id} [${f.kind}] ${f.text}`).join("\n");
}

// ---------- deterministic fallback ----------

const sentence = (t: string) => {
  const s = t.trim();
  return /[.!?]$/.test(s) ? s : s + ".";
};

const plural = (n: number, w: string, group = false) =>
  `${group ? n.toLocaleString("en-US") : n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
const num = (f: Fact, k: string): number | undefined =>
  typeof f.values?.[k] === "number" ? (f.values[k] as number) : undefined;

interface Candidate {
  bucket: "repo" | "skill" | "language" | "activity" | "other";
  weight: number;
  claim: InsightClaim;
}

/**
 * Resume-bullet candidates drawn from repo / skill / language / activity facts. Profile trivia
 * (join year, follower counts, repository totals, caveats, role scores) is never a bullet.
 */
export function bulletCandidates(facts: FactSheet): Candidate[] {
  const out: Candidate[] = [];
  for (const f of facts) {
    const stars = num(f, "stars");
    if (f.kind === "repo") {
      const named = !!f.source && !/^https?:/i.test(f.source);
      if (named && stars !== undefined && stars > 0) {
        const lang = typeof f.values?.language === "string" ? ` (${f.values.language})` : "";
        out.push({
          bucket: "repo",
          weight: stars,
          claim: {
            text: `Maintains ${f.source}${lang}, which has ${plural(stars, "star", true)}.`,
            cites: [f.id],
          },
        });
      } else if (!named && stars !== undefined && stars > 0 && num(f, "analyzed") === undefined) {
        out.push({
          bucket: "repo",
          weight: 0,
          claim: {
            text: `Original repositories have ${plural(stars, "star", true)} in total.`,
            cites: [f.id],
          },
        });
      } else if (!f.values || Object.keys(f.values).length === 0) {
        // legacy facts without structured values: state them verbatim
        out.push({ bucket: "repo", weight: 0, claim: { text: sentence(f.text), cites: [f.id] } });
      }
    } else if (f.kind === "skill") {
      const prof = num(f, "proficiency");
      const repos = num(f, "repos");
      const name = /^(.+?) shows evidence in /.exec(f.text)?.[1];
      if (prof !== undefined && prof >= 2 && repos !== undefined && name) {
        out.push({
          bucket: "skill",
          weight: prof * 10 + repos,
          claim: {
            text: `Demonstrates ${name} across ${plural(repos, "repository")} (proficiency ${prof} of 4).`,
            cites: [f.id],
          },
        });
      } else if (prof === undefined) {
        out.push({ bucket: "skill", weight: 0, claim: { text: sentence(f.text), cites: [f.id] } });
      }
    } else if (f.kind === "language") {
      const pct = num(f, "percent");
      const lang = f.values?.language;
      if (pct !== undefined && typeof lang === "string") {
        if (pct >= 15)
          out.push({
            bucket: "language",
            weight: pct,
            claim: {
              text:
                f.values?.basis === "bytes"
                  ? `Writes mostly ${lang}: ${pct}% of analyzed code by bytes.`
                  : `Uses ${lang} as the primary language in ${pct}% of analyzed repositories.`,
              cites: [f.id],
            },
          });
      } else if (!f.values || Object.keys(f.values).length === 0) {
        out.push({ bucket: "language", weight: 0, claim: { text: sentence(f.text), cites: [f.id] } });
      }
    } else if (f.kind === "activity") {
      const commits = num(f, "commits");
      const prs = num(f, "pullRequests");
      if (commits !== undefined && prs !== undefined) {
        if (commits + prs > 0)
          out.push({
            bucket: "activity",
            weight: commits,
            claim: {
              text: `Recorded ${plural(commits, "commit")} and ${plural(prs, "pull request")} in the last 12 months.`,
              cites: [f.id],
            },
          });
      } else if (!f.values || Object.keys(f.values).length === 0) {
        out.push({ bucket: "activity", weight: 0, claim: { text: sentence(f.text), cites: [f.id] } });
      }
    }
  }
  return out;
}

function pickBullets(cands: Candidate[], max: number): InsightClaim[] {
  const buckets: Record<string, Candidate[]> = {};
  for (const c of cands) (buckets[c.bucket] ??= []).push(c);
  for (const k of Object.keys(buckets)) buckets[k].sort((a, b) => b.weight - a.weight);
  const order = ["repo", "skill", "language", "activity", "repo", "skill", "repo", "skill"];
  const taken = new Map<string, number>();
  const out: InsightClaim[] = [];
  for (const k of order) {
    const i = taken.get(k) ?? 0;
    const c = buckets[k]?.[i];
    if (!c) continue;
    taken.set(k, i + 1);
    out.push(c.claim);
    if (out.length >= max) break;
  }
  return out;
}

/** States only what facts say; makes no claims of its own and never uses profile trivia as a bullet. */
export function generateTemplateInsights(
  facts: FactSheet,
  username = "",
  reason = "template requested",
): Insights {
  const all = sanitizeFacts(facts);
  // never echo a claim that fails the verifier's own checks (e.g. injected titles in descriptions)
  const gaps = all.filter(
    (f) => /^(gap|hygiene)/.test(f.kind) && verifyClaim({ text: sentence(f.text), cites: [f.id] }, all).ok,
  );
  const cands = bulletCandidates(all).filter((c) => verifyClaim(c.claim, all).ok);
  const resumeBullets = pickBullets(cands, 5).map((b) => ({ ...b, source: "template" as const }));
  const skillHead = cands.filter((c) => c.bucket === "skill").sort((a, b) => b.weight - a.weight)[0];
  const langHead = cands.filter((c) => c.bucket === "language").sort((a, b) => b.weight - a.weight)[0];
  const headSrc = skillHead ?? langHead ?? cands[0];
  let linkedinHeadline: InsightClaim = { text: "", cites: [] };
  if (headSrc) {
    const f = all.find((x) => x.id === headSrc.claim.cites[0]);
    const skillName = /^(.+?) shows evidence in /.exec(f?.text ?? "")?.[1];
    const lang = typeof f?.values?.language === "string" ? f.values.language : undefined;
    const text = skillName
      ? `Developer with demonstrated ${skillName} experience`
      : lang
        ? `Developer who writes mostly ${lang}`
        : headSrc.claim.text.replace(/[.!?]$/, "");
    linkedinHeadline = { text: text.slice(0, 120), cites: headSrc.claim.cites };
  }
  const aboutBits = resumeBullets.slice(0, 3);
  const about: InsightClaim = {
    text: aboutBits.map((b) => b.text).join(" "),
    cites: [...new Set(aboutBits.flatMap((b) => b.cites))],
  };
  const roadmap = gaps.slice(0, 4).map((f) => ({ text: `Address: ${sentence(f.text)}`, cites: [f.id] }));
  return {
    username,
    mode: "template",
    model: "template",
    promptVersion: PROMPT_VERSION,
    resumeBullets,
    linkedinHeadline,
    about,
    roadmap,
    droppedClaims: 0,
    toppedUp: 0,
    fallbackReason: reason,
  };
}

// ---------- resume-bullet worthiness ----------

/** Facts a resume line may be built on. Strength scores, caveats and profile trivia are about the report, not the work. */
const BULLET_FACT_KINDS = new Set(["repo", "language", "skill", "activity"]);
const NEGATIVE_OR_META =
  /^\s*(no|not|zero|without)\b|\bopportunity to\b|\bprofile strength\b|\bstrength score\b|\bimpact score\b|\b\d+\s*\/\s*100\b/i;

/** A bullet must cite at least one work fact and must not be negative or describe the tool's own score. */
export function isResumeWorthy(claim: { text: string; cites: string[] }, facts: FactSheet): boolean {
  if (NEGATIVE_OR_META.test(claim.text)) return false;
  const byId = new Map(facts.map((f) => [f.id, f] as const));
  return claim.cites.some((id) => BULLET_FACT_KINDS.has(byId.get(id)?.kind ?? ""));
}

// ---------- LLM path ----------

export interface GenerateOptions {
  username: string;
  facts: FactSheet;
  client?: LlmClient;
  cache?: LlmCache;
  forceTemplate?: boolean;
}

export async function generateInsights(opts: GenerateOptions): Promise<Insights> {
  const { username } = opts;
  const facts = sanitizeFacts(opts.facts);
  const tpl = (reason: string) => generateTemplateInsights(facts, username, reason);

  if (opts.forceTemplate) return tpl("template requested");
  if (facts.length < 2) return tpl("not enough facts");
  const client = opts.client ?? (isLlmConfigured() ? getLlm() : undefined);
  if (!client || !client.isConfigured()) return tpl("LLM not configured");

  const cache = opts.cache ?? getLlmCache();
  const key = cacheKey(JSON.stringify(facts), PROMPT_VERSION, client.model);
  const hit = await cache.get<Insights>(key);
  if (hit) return { ...hit, username, cached: true };

  try {
    const res = await client.json({
      task: "insights",
      system: loadPrompt("insights.v3.md", PROMPT_VERSION),
      user: [
        `Developer: ${sanitizeUntrusted(username, 40)}`,
        "FACT SHEET (ids you may cite):",
        dataBlock("fact_sheet", renderFacts(facts)),
      ].join("\n"),
      schema: OutSchema,
      schemaName: "insights",
      reasoningEffort: "low",
      temperature: 0.3,
      maxTokens: 2500,
    });

    let dropped = 0;
    const keep = (cs: Claim[]) =>
      cs.filter((c) => {
        const v = verifyClaim(c, facts);
        if (!v.ok) dropped++;
        return v.ok;
      });
    const llmBullets = keep(res.data.resumeBullets.filter((b) => isResumeWorthy(b, facts))).map((b) => ({
      ...b,
      source: "llm" as const,
    }));
    const roadmap = keep(res.data.roadmap);
    const [headline] = keep([res.data.headline]);
    const [about] = keep([res.data.about]);

    // Zero survivors: full template fallback. Some survivors: keep them and top up with verified template bullets.
    if (llmBullets.length === 0) return tpl("only 0 grounded bullets survived verification");
    const topped = topUpBullets(llmBullets, facts);
    if (topped.bullets.length < MIN_BULLETS) {
      return tpl(`only ${llmBullets.length} grounded bullets survived verification`);
    }
    const resumeBullets = topped.bullets;
    const t = generateTemplateInsights(facts, username);
    const out: Insights = {
      username,
      mode: "llm",
      model: res.model,
      promptVersion: PROMPT_VERSION,
      resumeBullets,
      // a dropped headline/about is replaced by the verbatim-facts version, never an unverified one
      linkedinHeadline: headline && headline.text.length <= 120 ? headline : t.linkedinHeadline,
      about: about ?? t.about,
      roadmap,
      droppedClaims: dropped,
      toppedUp: topped.added,
    };
    await cache.set(key, out);
    return out;
  } catch (e: any) {
    return tpl(`LLM unavailable (${e?.code ?? "error"})`);
  }
}

export { extractRequirementsLLM } from "./llm/jd";
export type { JdRequirement } from "./llm/jd";
