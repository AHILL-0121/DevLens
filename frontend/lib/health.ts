/**
 * Health check logic (pure; probes are injected). The result never contains secrets or error text:
 * only fixed enum strings. "degraded" means the app still serves but the database probe failed.
 * Missing optional configuration (LLM key, GitHub token, OAuth) is reported in `checks` but is not degradation.
 */
export type DbCheck = "ok" | "skipped" | "error";
export type ConfigCheck = "configured" | "not_configured";

export interface HealthReport {
  status: "ok" | "degraded";
  time: string;
  checks: { database: DbCheck; llm: ConfigCheck; githubToken: ConfigCheck; oauth: ConfigCheck };
}

export interface HealthProbes {
  /** undefined = no database configured (check is skipped). Must resolve when the DB answers. */
  database?: () => Promise<unknown>;
  llmConfigured: boolean;
  githubTokenConfigured: boolean;
  oauthConfigured: boolean;
  timeoutMs?: number;
  now?: () => Date;
}

const cfg = (b: boolean): ConfigCheck => (b ? "configured" : "not_configured");

export async function computeHealth(p: HealthProbes): Promise<HealthReport> {
  let database: DbCheck = "skipped";
  if (p.database) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        p.database(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), p.timeoutMs ?? 2000);
        }),
      ]);
      database = "ok";
    } catch {
      database = "error";
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    status: database === "error" ? "degraded" : "ok",
    time: (p.now ?? (() => new Date()))().toISOString(),
    checks: {
      database,
      llm: cfg(p.llmConfigured),
      githubToken: cfg(p.githubTokenConfigured),
      oauth: cfg(p.oauthConfigured),
    },
  };
}
