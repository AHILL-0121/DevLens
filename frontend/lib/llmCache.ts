import { createHash } from "crypto";

/** Async interface so a Postgres (Neon/Prisma) store can replace the in-memory one later. */
export interface LlmCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
}

export function cacheKey(factsJson: string, promptVersion: string, model: string): string {
  return createHash("sha256").update(`${factsJson}\n${promptVersion}\n${model}`).digest("hex");
}

export class MemoryLlmCache implements LlmCache {
  private m = new Map<string, { v: unknown; exp: number }>();
  constructor(
    private defaultTtlMs = 24 * 3600_000,
    private maxEntries = 500,
    private now = () => Date.now(),
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    const e = this.m.get(key);
    if (!e) return undefined;
    if (e.exp <= this.now()) {
      this.m.delete(key);
      return undefined;
    }
    return e.v as T;
  }

  async set<T>(key: string, value: T, ttlMs = this.defaultTtlMs): Promise<void> {
    if (this.m.size >= this.maxEntries) {
      const first = this.m.keys().next().value;
      if (first !== undefined) this.m.delete(first);
    }
    this.m.set(key, { v: value, exp: this.now() + ttlMs });
  }
}

let shared: LlmCache | undefined;
export function getLlmCache(): LlmCache {
  return (shared ??= new MemoryLlmCache());
}
