import { z } from "zod";

const serverSchema = z.object({
  NEXTAUTH_SECRET: z.string().min(16, "must be at least 16 characters"),
  NEXTAUTH_URL: z.string().url().optional(), // Vercel infers it on previews
  // Optional: without them sign-in is unavailable, but analysis and all public pages keep working.
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(), // only needed for migrations
  GITHUB_TOKEN: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(15000),
  LLM_JUDGE_MODEL: z.string().min(1).optional(),
  RATE_LIMIT_STORE: z.enum(["memory", "postgres"]).default("memory"),
  IP_HASH_SECRET: z.string().min(16).optional(),
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

function blankToUndefined(raw: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const key of Object.keys(serverSchema.shape)) {
    const v = raw[key];
    out[key] = v === undefined || v.trim() === "" ? undefined : v;
  }
  return out;
}

/**
 * Validates server env lazily (never at import time, so `next build` works
 * without secrets). Throws one readable error listing every problem.
 */
export function getEnv(raw: NodeJS.ProcessEnv = process.env): ServerEnv {
  if (cached && raw === process.env) return cached;
  const result = serverSchema.safeParse(blankToUndefined(raw));
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid or missing environment variables:\n${lines.join("\n")}`);
  }
  if (raw === process.env) cached = result.data;
  return result.data;
}
