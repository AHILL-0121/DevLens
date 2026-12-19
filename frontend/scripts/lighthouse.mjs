// Usage: node scripts/lighthouse.mjs [url] [--path=/]
// Audits a RUNNING server (e.g. `npm run build && npx next start -p 3333`) with Lighthouse, desktop + mobile,
// and prints the four category scores. Uses Microsoft Edge via CHROME_PATH unless CHROME_PATH is already set.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const base = args.find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:3333";
const pagePath = (args.find((a) => a.startsWith("--path=")) ?? "--path=/").slice(7);
const url = base.replace(/\/$/, "") + pagePath;

const edgeCandidates = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/microsoft-edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const chrome = process.env.CHROME_PATH ?? edgeCandidates.find((p) => existsSync(p));
if (!chrome) {
  console.error("No Edge/Chrome found. Set CHROME_PATH.");
  process.exit(2);
}

const dir = mkdtempSync(path.join(tmpdir(), "lh-"));
let failed = false;
console.log(`Lighthouse ${url}\nbrowser: ${chrome}\n`);
for (const preset of ["desktop", "mobile"]) {
  const out = path.join(dir, `${preset}.json`);
  const lhArgs = [
    "--yes",
    "lighthouse",
    url,
    "--output=json",
    `--output-path=${out}`,
    "--quiet",
    "--only-categories=performance,accessibility,best-practices,seo",
    "--chrome-flags=--headless=new --no-sandbox",
    ...(preset === "desktop" ? ["--preset=desktop"] : []),
  ];
  const r = spawnSync("npx", lhArgs, {
    env: { ...process.env, CHROME_PATH: chrome },
    encoding: "utf8",
    shell: true,
  });
  if (r.status !== 0 || !existsSync(out)) {
    failed = true;
    console.error(
      `${preset}: lighthouse failed to run (exit ${r.status}).\n${(r.stderr || r.stdout || "").slice(-600)}`,
    );
    continue;
  }
  const cats = JSON.parse(readFileSync(out, "utf8")).categories;
  const s = (k) => Math.round((cats[k]?.score ?? 0) * 100);
  console.log(
    `${preset.padEnd(8)} performance ${s("performance")}  accessibility ${s("accessibility")}  best-practices ${s("best-practices")}  seo ${s("seo")}`,
  );
}
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
