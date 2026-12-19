// Parses every workflow/dependabot YAML file (offline) using the `yaml` package if present in node_modules.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../.github");
let YAML;
try {
  YAML = require("js-yaml");
} catch {
  console.error("The js-yaml package (a transitive dependency) is not installed; cannot validate.");
  process.exit(2);
}
const files = [
  ...fs.readdirSync(path.join(root, "workflows")).map((f) => path.join(root, "workflows", f)),
  path.join(root, "dependabot.yml"),
].filter((f) => /\.ya?ml$/.test(f));
let bad = 0;
for (const f of files) {
  try {
    const doc = YAML.load(fs.readFileSync(f, "utf8"));
    if (!doc || typeof doc !== "object") throw new Error("not a mapping");
    console.log("ok  ", path.relative(root, f));
  } catch (e) {
    bad++;
    console.error("FAIL", path.relative(root, f), e.message);
  }
}
process.exit(bad ? 1 : 0);
