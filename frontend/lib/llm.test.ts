import { describe, it, expect } from "vitest";
import { z } from "zod";
import { createLlmClient, LlmError } from "./llm";

const Schema = z.object({ a: z.number() });
const ok = (content: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }),
    { status: 200 },
  );

function mk(responses: (Response | Error)[], extra: any = {}) {
  const calls: any[] = [];
  const fetchFn = (async (_u: any, init: any) => {
    calls.push(JSON.parse(init.body));
    const r = responses.shift()!;
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  const metrics: any[] = [];
  const client = createLlmClient({
    apiKey: "k",
    fetch: fetchFn,
    sleep: async () => {},
    logger: (m) => metrics.push(m),
    ...extra,
  });
  return { client, calls, metrics };
}
const req = { task: "t", system: "s", user: "u", schema: Schema };

describe("llm client", () => {
  it("returns validated data, usage, mode and logs metrics", async () => {
    const { client, calls, metrics } = mk([ok('{"a":1}')]);
    const r = await client.json({ ...req, reasoningEffort: "low" });
    expect(r.data).toEqual({ a: 1 });
    expect(r.mode).toBe("json_schema");
    expect(r.usage.totalTokens).toBe(15);
    expect(calls[0].response_format.type).toBe("json_schema");
    expect(calls[0].reasoning_effort).toBe("low");
    expect(JSON.stringify(metrics)).not.toContain("Bearer");
  });
  it("falls back to json_object when schema mode is rejected, and remembers", async () => {
    const { client, calls } = mk([
      new Response('{"error":{"message":"response_format json_schema unsupported"}}', { status: 400 }),
      ok('{"a":2}'),
      ok('{"a":3}'),
    ]);
    const r = await client.json(req);
    expect(r.mode).toBe("json_object");
    expect(calls[1].response_format.type).toBe("json_object");
    await client.json(req);
    expect(calls[2].response_format.type).toBe("json_object");
  });
  it("drops reasoning_effort if rejected", async () => {
    const { client, calls } = mk([
      new Response('{"error":{"message":"reasoning_effort is not supported"}}', { status: 400 }),
      ok('{"a":1}'),
    ]);
    await client.json({ ...req, reasoningEffort: "high" });
    expect(calls[1].reasoning_effort).toBeUndefined();
  });
  it("retries once with the validation error, then succeeds", async () => {
    const { client, calls } = mk([ok('{"a":"x"}'), ok('{"a":5}')]);
    const r = await client.json(req);
    expect(r.data.a).toBe(5);
    expect(calls[1].messages.at(-1).content).toContain("invalid");
  });
  it("throws invalid_output after the second bad response", async () => {
    const { client } = mk([ok("nope"), ok("still nope")]);
    await expect(client.json(req)).rejects.toMatchObject({ code: "invalid_output" });
  });
  it("retries 429 honouring retry-after, then 5xx", async () => {
    const sleeps: number[] = [];
    const { client } = mk(
      [
        new Response("", { status: 429, headers: { "retry-after": "2" } }),
        new Response("", { status: 503 }),
        ok('{"a":1}'),
      ],
      { sleep: async (ms: number) => void sleeps.push(ms) },
    );
    await client.json(req);
    expect(sleeps).toEqual([2000, 1000]);
  });
  it("surfaces rate_limited when retries are exhausted", async () => {
    const { client } = mk([429, 429, 429].map(() => new Response("", { status: 429 })));
    await expect(client.json(req)).rejects.toMatchObject({ code: "rate_limited" });
  });
  it("times out via AbortController", async () => {
    const fetchFn = ((_u: any, init: any) =>
      new Promise((_, rej) =>
        init.signal.addEventListener("abort", () =>
          rej(Object.assign(new Error("a"), { name: "AbortError" })),
        ),
      )) as unknown as typeof fetch;
    const client = createLlmClient({ apiKey: "k", fetch: fetchFn, timeoutMs: 20, logger: () => {} });
    await expect(client.json(req)).rejects.toMatchObject({ code: "timeout" });
  });
  it("circuit breaker opens, then half-opens after cooldown", async () => {
    let t = 0;
    const bad = () => new Response("", { status: 400 });
    const { client } = mk([bad(), bad(), ok('{"a":1}')], {
      breakerThreshold: 2,
      breakerCooldownMs: 1000,
      now: () => t,
    });
    await expect(client.json(req)).rejects.toBeInstanceOf(LlmError);
    await expect(client.json(req)).rejects.toBeInstanceOf(LlmError);
    await expect(client.json(req)).rejects.toMatchObject({ code: "circuit_open" });
    t = 2000;
    await expect(client.json(req)).resolves.toBeTruthy();
  });
  it("no key => no_key without fetching", async () => {
    const client = createLlmClient({
      apiKey: "",
      fetch: (() => {
        throw new Error("no");
      }) as any,
    });
    const saved = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    await expect(client.json(req)).rejects.toMatchObject({ code: "no_key" });
    if (saved) process.env.GROQ_API_KEY = saved;
  });

  describe("Groq json_validate_failed 400s", () => {
    const trunc = () =>
      new Response(
        '{"error":{"code":"json_validate_failed","type":"invalid_request_error","message":"max completion tokens reached before generating a valid document"}}',
        { status: 400 },
      );
    const invalid = () =>
      new Response(
        '{"error":{"code":"json_validate_failed","type":"invalid_request_error","message":"Failed to validate JSON."}}',
        { status: 400 },
      );
    it("raises max_tokens once when the generation was truncated, and logs errorDetail", async () => {
      const { client, calls, metrics } = mk([trunc(), ok('{"a":4}')]);
      const r = await client.json({ ...req, maxTokens: 2000 });
      expect(r.data).toEqual({ a: 4 });
      expect(calls[0].max_tokens).toBe(2000);
      expect(calls[1].max_tokens).toBeGreaterThan(2000);
      expect(calls[1].response_format.type).toBe("json_schema");
      expect(metrics[0]).toMatchObject({ httpStatus: 400 });
      expect(metrics[0].errorDetail).toMatch(/json_validate_failed/);
    });
    it("json_validate_failed in strict mode retries as json_object without disabling strict mode globally", async () => {
      const { client, calls } = mk([invalid(), ok('{"a":5}'), ok('{"a":6}')]);
      await client.json(req);
      expect(calls[1].response_format.type).toBe("json_object");
      await client.json(req);
      expect(calls[2].response_format.type).toBe("json_schema");
    });
    it("a 400 on json_schema falls back to json_object, then to the template with fallbackReason", async () => {
      const { generateInsights } = await import("./insights");
      const { MemoryLlmCache } = await import("./llmCache");
      const { client } = mk([invalid(), invalid(), invalid(), invalid()]);
      const facts = [
        { id: "F1", kind: "repo", text: "devlens has 40 stars", source: "devlens", values: { stars: 40 } },
        { id: "F2", kind: "repo", text: "api has 12 stars", source: "api", values: { stars: 12 } },
        { id: "F3", kind: "repo", text: "web has 3 stars", source: "web", values: { stars: 3 } },
      ];
      const r = await generateInsights({ username: "u", facts, client, cache: new MemoryLlmCache() });
      expect(r.mode).toBe("template");
      expect(r.fallbackReason).toMatch(/LLM unavailable \(http\)/);
    });
  });
});
