/**
 * Prints metric deltas of evals/results/latest.json against evals/results/baseline.json.
 * Run after `npm run eval`:  npx vite-node evals/compare.ts
 * Exit code 1 if skill-extraction F1 dropped by more than 0.03 (same rule the eval test enforces).
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(__dirname, "results");
const read = (f: string) => {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) {
    console.error(`missing ${p}. Run \`npm run eval\` (and EVAL_WRITE_BASELINE=1 once for the baseline).`);
    process.exit(2);
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
};
const latest = read("latest.json");
const base = read("baseline.json");

const row = (label: string, a: number, b: number) => {
  const d = a - b;
  const sign = d > 0.0005 ? "+" : d < -0.0005 ? "" : " ";
  console.log(`${label.padEnd(34)} ${b.toFixed(3)} -> ${a.toFixed(3)}  (${sign}${d.toFixed(3)})`);
  return d;
};

console.log(
  `baseline ${base.date} (rubric ${base.rubricVersion}, ${base.promptVersion})  vs  latest ${latest.date} (rubric ${latest.rubricVersion}, ${latest.promptVersion})\n`,
);
let worst = 0;
for (const set of ["synthetic", "real"] as const) {
  for (const k of ["precision", "recall", "f1"] as const) {
    const d = row(`${set} ${k}`, latest[set].macro[k], base[set].macro[k]);
    if (k === "f1") worst = Math.min(worst, d);
  }
}
row("synthetic role accuracy", latest.synthetic.macro.roleAccuracy, base.synthetic.macro.roleAccuracy);
row("synthetic forbidden hits", latest.synthetic.macro.forbiddenHits, base.synthetic.macro.forbiddenHits);
row("real forbidden hits", latest.real.macro.forbiddenHits, base.real.macro.forbiddenHits);

const byName = new Map<string, number>(
  base.synthetic.rows.map((r: { name: string; f1: number }) => [r.name, r.f1]),
);
const moved = latest.synthetic.rows.filter(
  (r: { name: string; f1: number }) => Math.abs(r.f1 - (byName.get(r.name) ?? r.f1)) > 0.0005,
);
if (moved.length) {
  console.log("\nper-fixture F1 changes:");
  for (const r of moved)
    console.log(`  ${r.name}: ${(byName.get(r.name) ?? 0).toFixed(3)} -> ${r.f1.toFixed(3)}`);
}
if (worst < -0.03) {
  console.error("\nFAIL: F1 dropped by more than 0.03");
  process.exit(1);
}
console.log("\nOK");
