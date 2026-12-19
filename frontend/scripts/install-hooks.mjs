// Prints how to enable the repo's git hooks. It does not change git config for you.
import { chmodSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.githooks/pre-commit");
try {
  chmodSync(hook, 0o755);
} catch {
  /* best effort on Windows */
}
console.log(
  "To enable the pre-commit hook, run once from the repo root:\n\n  git config core.hooksPath .githooks\n",
);
console.log("Optional: DEVLENS_HOOK_TYPECHECK=1 also runs tsc on every commit.");
