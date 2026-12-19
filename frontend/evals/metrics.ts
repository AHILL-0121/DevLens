import fs from "node:fs";
import path from "node:path";
import { analyzeProfile } from "@/lib/analyzer";
import { rankRoles } from "@/lib/roleMatcher";
import { heldSkills } from "@/lib/skillModel";
import { RUBRIC_VERSION } from "@/lib/profileStrength";
import { PROMPT_VERSION } from "@/lib/insights";
import type { GitHubData } from "@/types/profile";
import { FIXTURE_NOW, loadFixtures } from "./helpers";

export interface Prf {
  precision: number;
  recall: number;
  f1: number;
}
export interface FixtureRow extends Prf {
  name: string;
  role: string;
  expectedRole: string;
  roleOk: boolean;
  forbiddenHits: string[];
  strength: number;
}
export interface EvalMetrics {
  date: string;
  rubricVersion: string;
  promptVersion: string;
  synthetic: { macro: Prf & { roleAccuracy: number; forbiddenHits: number }; rows: FixtureRow[] };
  real: {
    macro: Prf & { forbiddenHits: number };
    rows: (Prf & { name: string; predicted: string[]; missed: string[]; forbiddenHits: string[] })[];
  };
}

export const REAL_DIR = path.resolve(__dirname, "../fixtures/real");
export const RESULTS_DIR = path.resolve(__dirname, "results");

export function prf(pred: Set<string>, expected: Set<string>, ok: Set<string>): Prf {
  const tp = Array.from(pred).filter((s) => ok.has(s)).length;
  const hit = Array.from(expected).filter((s) => pred.has(s)).length;
  const precision = pred.size ? tp / pred.size : expected.size === 0 ? 1 : 0;
  const recall = expected.size ? hit / expected.size : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function computeMetrics(): EvalMetrics {
  const fixtures = loadFixtures();
  const rows: FixtureRow[] = fixtures.map((fx) => {
    const full = analyzeProfile(fx.data, FIXTURE_NOW);
    const pred = new Set(heldSkills(full.skillModel, 1).map((s) => s.id));
    const expected = new Set(fx.expected.expectedSkills);
    const ok = new Set([...fx.expected.expectedSkills, ...fx.expected.acceptableExtras]);
    const m = prf(pred, expected, ok);
    const ranked = rankRoles(full.skillModel);
    let roleOk: boolean;
    let top: string;
    if (fx.expected.bestRole === null) {
      roleOk = ranked.every((r) => r.insufficientEvidence) && ranked[0].score < 15;
      top = roleOk ? "(none)" : ranked[0].roleId!;
    } else {
      top = ranked[0].roleId!;
      roleOk = top === fx.expected.bestRole || (fx.expected.acceptableRoles ?? []).includes(top);
    }
    return {
      name: fx.name,
      ...m,
      role: top,
      expectedRole: fx.expected.bestRole ?? "(none)",
      roleOk,
      forbiddenHits: fx.expected.absentSkills.filter((s) => pred.has(s)),
      strength: full.strength.total,
    };
  });
  const withSkills = rows.filter((_, i) => fixtures[i].expected.expectedSkills.length > 0);

  const labels = JSON.parse(fs.readFileSync(path.join(REAL_DIR, "_labels.json"), "utf8")) as Record<
    string,
    { expectedSkills: string[]; acceptableExtras: string[]; absentSkills: string[] }
  >;
  const realRows = Object.keys(labels)
    .filter((k) => !k.startsWith("_"))
    .sort()
    .map((name) => {
      const rec = JSON.parse(fs.readFileSync(path.join(REAL_DIR, `${name}.json`), "utf8")) as {
        recordedAt: string;
        data: Pick<GitHubData, "user" | "repos" | "truncated" | "contributions">;
      };
      const full = analyzeProfile(rec.data, new Date(rec.recordedAt));
      const pred = new Set(heldSkills(full.skillModel, 1).map((s) => s.id));
      const l = labels[name];
      const m = prf(pred, new Set(l.expectedSkills), new Set([...l.expectedSkills, ...l.acceptableExtras]));
      return {
        name,
        ...m,
        predicted: [...pred].sort(),
        missed: l.expectedSkills.filter((s) => !pred.has(s)),
        forbiddenHits: l.absentSkills.filter((s) => pred.has(s)),
      };
    });

  return {
    date: new Date().toISOString().slice(0, 10),
    rubricVersion: RUBRIC_VERSION,
    promptVersion: PROMPT_VERSION,
    synthetic: {
      macro: {
        precision: avg(withSkills.map((r) => r.precision)),
        recall: avg(withSkills.map((r) => r.recall)),
        f1: avg(withSkills.map((r) => r.f1)),
        roleAccuracy: rows.filter((r) => r.roleOk).length / rows.length,
        forbiddenHits: rows.reduce((a, r) => a + r.forbiddenHits.length, 0),
      },
      rows,
    },
    real: {
      macro: {
        precision: avg(realRows.map((r) => r.precision)),
        recall: avg(realRows.map((r) => r.recall)),
        f1: avg(realRows.map((r) => r.f1)),
        forbiddenHits: realRows.reduce((a, r) => a + r.forbiddenHits.length, 0),
      },
      rows: realRows,
    },
  };
}

export function writeResults(m: EvalMetrics): string[] {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const dated = path.join(RESULTS_DIR, `${m.date}-rubric${m.rubricVersion}-${m.promptVersion}.json`);
  const body = JSON.stringify(m, null, 2) + "\n";
  fs.writeFileSync(dated, body);
  fs.writeFileSync(path.join(RESULTS_DIR, "latest.json"), body);
  const written = [dated, path.join(RESULTS_DIR, "latest.json")];
  if (process.env.EVAL_WRITE_BASELINE === "1") {
    fs.writeFileSync(path.join(RESULTS_DIR, "baseline.json"), body);
    written.push(path.join(RESULTS_DIR, "baseline.json"));
  }
  return written;
}
