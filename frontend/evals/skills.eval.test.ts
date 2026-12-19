import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeMetrics, RESULTS_DIR, writeResults, type EvalMetrics } from "./metrics";

/** Thresholds were set from measured values (see table printed by this test), with headroom. */
const THRESHOLDS = { precision: 0.85, recall: 0.88, f1: 0.88, roleAccuracy: 0.9, falsePositiveRate: 0.0 };
/** Real profiles are noisier (no byte counts, no manifests, hand labels): lower bar, same zero tolerance for forbidden skills. */
const REAL_THRESHOLDS = { precision: 0.85, recall: 0.7, f1: 0.75, forbiddenHits: 0 };
const MAX_F1_DROP = 0.03;

describe("skill extraction + role ranking eval", () => {
  const m = computeMetrics();

  it("meets thresholds on synthetic fixtures", () => {
    // eslint-disable-next-line no-console
    console.table(
      m.synthetic.rows.map((r) => ({
        fixture: r.name,
        precision: r.precision.toFixed(2),
        recall: r.recall.toFixed(2),
        F1: r.f1.toFixed(2),
        role: r.role,
        expected: r.expectedRole,
        ok: r.roleOk ? "yes" : "NO",
        "forbidden hits": r.forbiddenHits.join(","),
      })),
    );
    const s = m.synthetic.macro;
    // eslint-disable-next-line no-console
    console.log(
      `SYNTHETIC precision=${s.precision.toFixed(3)} recall=${s.recall.toFixed(3)} F1=${s.f1.toFixed(3)} roleAccuracy=${s.roleAccuracy.toFixed(3)} forbiddenHits=${s.forbiddenHits}`,
    );
    expect(s.precision).toBeGreaterThanOrEqual(THRESHOLDS.precision);
    expect(s.recall).toBeGreaterThanOrEqual(THRESHOLDS.recall);
    expect(s.f1).toBeGreaterThanOrEqual(THRESHOLDS.f1);
    expect(s.roleAccuracy).toBeGreaterThanOrEqual(THRESHOLDS.roleAccuracy);
    expect(s.forbiddenHits).toBeLessThanOrEqual(THRESHOLDS.falsePositiveRate);
  });

  it("meets the lower thresholds on real recorded profiles", () => {
    // eslint-disable-next-line no-console
    console.table(
      m.real.rows.map((r) => ({
        profile: r.name,
        precision: r.precision.toFixed(2),
        recall: r.recall.toFixed(2),
        F1: r.f1.toFixed(2),
        missed: r.missed.join(","),
        "forbidden hits": r.forbiddenHits.join(","),
      })),
    );
    const r = m.real.macro;
    // eslint-disable-next-line no-console
    console.log(
      `REAL (noisier, ${m.real.rows.length} profiles) precision=${r.precision.toFixed(3)} recall=${r.recall.toFixed(3)} F1=${r.f1.toFixed(3)} forbiddenHits=${r.forbiddenHits}`,
    );
    expect(r.precision).toBeGreaterThanOrEqual(REAL_THRESHOLDS.precision);
    expect(r.recall).toBeGreaterThanOrEqual(REAL_THRESHOLDS.recall);
    expect(r.f1).toBeGreaterThanOrEqual(REAL_THRESHOLDS.f1);
    expect(r.forbiddenHits).toBeLessThanOrEqual(REAL_THRESHOLDS.forbiddenHits);
  });

  it("profile strength is calibrated (spread across fixtures, monotone with evidence)", () => {
    const by = Object.fromEntries(m.synthetic.rows.map((r) => [r.name, r.strength]));
    const values = Object.values(by);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThanOrEqual(40);
    expect(by["empty-account"]).toBeLessThan(10);
    expect(by["prolific-maintainer"]).toBeGreaterThan(by["student-3-repos"]);
    expect(by["fork-heavy"]).toBeLessThan(by["frontend-dev"]);
  });

  it("stores results per rubricVersion / promptVersion", () => {
    const files = writeResults(m);
    expect(files.some((f) => f.endsWith(`-rubric${m.rubricVersion}-${m.promptVersion}.json`))).toBe(true);
    expect(fs.existsSync(path.join(RESULTS_DIR, "latest.json"))).toBe(true);
  });

  it("does not regress skill-extraction F1 by more than 0.03 vs the committed baseline", () => {
    const file = path.join(RESULTS_DIR, "baseline.json");
    expect(
      fs.existsSync(file),
      "evals/results/baseline.json is missing; generate with EVAL_WRITE_BASELINE=1 npm run eval",
    ).toBe(true);
    const base = JSON.parse(fs.readFileSync(file, "utf8")) as EvalMetrics;
    expect(m.synthetic.macro.f1).toBeGreaterThanOrEqual(base.synthetic.macro.f1 - MAX_F1_DROP);
    expect(m.real.macro.f1).toBeGreaterThanOrEqual(base.real.macro.f1 - MAX_F1_DROP);
  });
});
