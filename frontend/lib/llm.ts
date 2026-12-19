// SERVER ONLY. Never import this module from a client component (it reads GROQ_API_KEY).
// (The `server-only` package is not installed, so this is enforced by convention.)
import { z } from "zod";

export const DEFAULT_MODEL = "openai/gpt-oss-120b";
export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export type ReasoningEffort = "low" | "medium" | "high";
export type LlmMode = "json_schema" | "json_object";

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmMetric {
  task: string;
  model: string;
  mode: LlmMode;
  attempt: number;
  status: "ok" | "http_error" | "timeout" | "invalid" | "circuit_open";
  httpStatus?: number;
  /** Provider error code/message (e.g. json_validate_failed), truncated; never includes request content. */
  errorDetail?: string;
  latencyMs: number;
  usage?: LlmUsage;
}
export type LlmLogger = (m: LlmMetric) => void;

/** Extract {code, message} from an OpenAI-style error body, truncated. Never echoes the failed generation itself. */
function providerError(body: string): string | undefined {
  try {
    const e = JSON.parse(body)?.error;
    if (!e) return undefined;
    return [e.code, e.type, String(e.message ?? "").split("\n")[0]].filter(Boolean).join(" | ").slice(0, 240);
  } catch {
    return undefined;
  }
}

export type LlmErrorCode = "no_key" | "timeout" | "http" | "rate_limited" | "invalid_output" | "circuit_open";

export class LlmError extends Error {
  constructor(
    public code: LlmErrorCode,
    message: string,
    public httpStatus?: number,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

export interface LlmResult<T> {
  data: T;
  usage: LlmUsage;
  latencyMs: number;
  model: string;
  mode: LlmMode;
}

export interface LlmRequest<T> {
  task: string; // e.g. "insights", "jd" (logged; keep free of user text)
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName?: string;
  reasoningEffort?: ReasoningEffort;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmClientConfig {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxHttpRetries?: number;
  baseBackoffMs?: number;
  breakerThreshold?: number;
  breakerCooldownMs?: number;
  fetch?: typeof fetch;
  logger?: LlmLogger;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultLogger: LlmLogger = (m) => {
  // Metrics only: no keys, no prompts, no model output.
  // eslint-disable-next-line no-console -- the default metrics sink; callers can inject their own logger
  console.log(`[llm] ${JSON.stringify(m)}`);
};

function chatUsage(u: any): LlmUsage {
  return {
    promptTokens: Number(u?.prompt_tokens ?? 0),
    completionTokens: Number(u?.completion_tokens ?? 0),
    totalTokens: Number(u?.total_tokens ?? 0),
  };
}

export function isLlmConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.GROQ_API_KEY;
}

export function createLlmClient(cfg: LlmClientConfig = {}) {
  const env = process.env;
  const apiKey = () => cfg.apiKey ?? env.GROQ_API_KEY;
  const model = cfg.model ?? env.LLM_MODEL ?? DEFAULT_MODEL;
  const timeoutMs = cfg.timeoutMs ?? (Number(env.LLM_TIMEOUT_MS) || 15000);
  const maxHttpRetries = cfg.maxHttpRetries ?? 2;
  const baseBackoff = cfg.baseBackoffMs ?? 500;
  const threshold = cfg.breakerThreshold ?? 5;
  const cooldown = cfg.breakerCooldownMs ?? 30_000;
  const doFetch = cfg.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const log = cfg.logger ?? defaultLogger;
  const sleep = cfg.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = cfg.now ?? (() => Date.now());

  // Circuit breaker state
  let failures = 0;
  let openedAt = 0;
  // Learned capabilities (undefined = untested)
  let schemaOk: boolean | undefined;
  let reasoningOk: boolean | undefined;

  function breakerCheck() {
    if (failures >= threshold) {
      if (now() - openedAt < cooldown) {
        throw new LlmError("circuit_open", "LLM circuit breaker is open");
      }
      // half-open: allow one trial; a failure re-opens immediately
      openedAt = now();
    }
  }
  const onSuccess = () => {
    failures = 0;
  };
  const onFailure = () => {
    failures++;
    if (failures >= threshold) openedAt = now();
  };

  async function post(body: Record<string, unknown>) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(GROQ_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey()}`,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new LlmError("timeout", `LLM timeout after ${timeoutMs}ms`);
      throw new LlmError("http", `LLM network error: ${e?.message ?? "unknown"}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** One HTTP exchange with retries on 429/5xx. Returns parsed JSON body or a 4xx error info. */
  async function exchange(body: Record<string, unknown>, task: string, mode: LlmMode, attempt: number) {
    for (let i = 0; ; i++) {
      const t0 = now();
      let res: Response;
      try {
        res = await post(body);
      } catch (e) {
        log({
          task,
          model,
          mode,
          attempt,
          status: e instanceof LlmError && e.code === "timeout" ? "timeout" : "http_error",
          latencyMs: now() - t0,
        });
        if (i < maxHttpRetries && !(e instanceof LlmError && e.code === "timeout")) {
          await sleep(baseBackoff * 2 ** i);
          continue;
        }
        throw e;
      }
      const latencyMs = now() - t0;
      if (res.ok) {
        const json: any = await res.json();
        return { json, latencyMs };
      }
      const text = await res.text().catch(() => "");
      log({
        task,
        model,
        mode,
        attempt,
        status: "http_error",
        httpStatus: res.status,
        errorDetail: providerError(text),
        latencyMs,
      });
      if ((res.status === 429 || res.status >= 500) && i < maxHttpRetries) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10_000) : baseBackoff * 2 ** i;
        await sleep(wait);
        continue;
      }
      if (res.status === 429) throw new LlmError("rate_limited", "LLM rate limited", 429);
      return { error: { status: res.status, text }, latencyMs };
    }
  }

  async function json<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    if (!apiKey()) throw new LlmError("no_key", "GROQ_API_KEY not set");
    breakerCheck();

    const jsonSchema = z.toJSONSchema(req.schema) as Record<string, unknown>;
    delete (jsonSchema as any).$schema;
    let mode: LlmMode = schemaOk === false ? "json_object" : "json_schema";
    const messages: { role: string; content: string }[] = [{ role: "user", content: req.user }];
    const usageTotal: LlmUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let totalLatency = 0;
    let lastErr = "";

    const system = () =>
      mode === "json_object"
        ? `${req.system}\n\nReturn ONLY a single JSON object that conforms to this JSON Schema:\n${JSON.stringify(jsonSchema)}`
        : req.system;

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        let useEffort = req.reasoningEffort && reasoningOk !== false;
        let parsedContent: string | undefined;
        // Output budget. Reasoning tokens count against max_tokens, so a truncated generation is raised once.
        let maxTokens = req.maxTokens ?? 2000;
        let bumped = false;
        let localObject = false; // json_validate_failed in strict mode: one json_object retry, without learning schemaOk=false
        // Up to 4 negotiation passes (schema -> json_object, drop reasoning_effort, raise token budget)
        for (let neg = 0; neg < 4; neg++) {
          const body: Record<string, unknown> = {
            model,
            temperature: req.temperature ?? 0.2,
            max_tokens: maxTokens,
            messages: [{ role: "system", content: system() }, ...messages],
            response_format:
              mode === "json_schema"
                ? {
                    type: "json_schema",
                    json_schema: { name: req.schemaName ?? "output", strict: true, schema: jsonSchema },
                  }
                : { type: "json_object" },
          };
          if (useEffort) body.reasoning_effort = req.reasoningEffort;
          const r: any = await exchange(body, req.task, mode, attempt);
          totalLatency += r.latencyMs;
          if (r.error) {
            const t = String(r.error.text).toLowerCase();
            if (r.error.status === 400 || r.error.status === 422) {
              // Groq: "json_validate_failed ... max completion tokens reached" = reasoning + output hit the cap
              if (t.includes("json_validate_failed")) {
                if (t.includes("max completion tokens") && !bumped) {
                  bumped = true;
                  maxTokens = Math.min(Math.ceil(maxTokens * 1.75), 6000);
                  continue;
                }
                if (mode === "json_schema" && !localObject) {
                  localObject = true;
                  mode = "json_object";
                  continue;
                }
              }
              if (useEffort && t.includes("reasoning")) {
                reasoningOk = false;
                useEffort = false;
                continue;
              }
              if (
                mode === "json_schema" &&
                (t.includes("response_format") ||
                  t.includes("json_schema") ||
                  t.includes("schema") ||
                  t.includes("structured"))
              ) {
                schemaOk = false;
                mode = "json_object";
                continue;
              }
            }
            throw new LlmError("http", `LLM HTTP ${r.error.status}`, r.error.status);
          }
          if (useEffort) reasoningOk = true;
          if (mode === "json_schema") schemaOk = true;
          const u = chatUsage(r.json?.usage);
          usageTotal.promptTokens += u.promptTokens;
          usageTotal.completionTokens += u.completionTokens;
          usageTotal.totalTokens += u.totalTokens;
          parsedContent = r.json?.choices?.[0]?.message?.content ?? "";
          break;
        }
        if (parsedContent === undefined) throw new LlmError("http", "LLM capability negotiation failed");

        let problem: string | undefined;
        try {
          const parsed = JSON.parse(stripFence(parsedContent));
          const v = req.schema.safeParse(parsed);
          if (v.success) {
            onSuccess();
            log({
              task: req.task,
              model,
              mode,
              attempt,
              status: "ok",
              latencyMs: totalLatency,
              usage: usageTotal,
            });
            return { data: v.data, usage: usageTotal, latencyMs: totalLatency, model, mode };
          }
          problem = z.prettifyError(v.error);
        } catch (e: any) {
          problem = `Not valid JSON: ${e?.message}`;
        }
        lastErr = problem ?? "";
        log({
          task: req.task,
          model,
          mode,
          attempt,
          status: "invalid",
          latencyMs: totalLatency,
          usage: usageTotal,
        });
        messages.push(
          { role: "assistant", content: parsedContent.slice(0, 4000) },
          {
            role: "user",
            content: `Your previous output was invalid:\n${problem}\nReturn corrected JSON only.`,
          },
        );
      }
      throw new LlmError("invalid_output", `LLM output failed validation: ${lastErr.slice(0, 300)}`);
    } catch (e) {
      // Bad model output is not an outage; don't trip the breaker for it.
      if (!(e instanceof LlmError) || e.code !== "invalid_output") onFailure();
      throw e;
    }
  }

  return {
    json,
    model,
    isConfigured: () => !!apiKey(),
    /** test/inspection helpers */
    _state: () => ({ failures, schemaOk, reasoningOk }),
  };
}

function stripFence(s: string): string {
  const m = s.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return m ? m[1] : s.trim();
}

export type LlmClient = ReturnType<typeof createLlmClient>;

let shared: LlmClient | undefined;
/** Process-wide client (shared circuit breaker). */
export function getLlm(): LlmClient {
  return (shared ??= createLlmClient());
}
