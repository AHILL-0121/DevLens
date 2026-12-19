import fs from "fs";
import path from "path";
import { sanitizeControlChars } from "../verifier";

/**
 * Loads prompts/<name>.md. NOTE for deployment: on Vercel add
 * `outputFileTracingIncludes: { "/api/**": ["./prompts/**"] }` to next.config so the files ship.
 * If the file is missing this throws and callers fall back to the template generator.
 */
export function loadPrompt(name: string, promptVersion: string): string {
  const file = path.join(process.cwd(), "prompts", name);
  return fs.readFileSync(file, "utf8").replace(/\{\{PROMPT_VERSION\}\}/g, promptVersion);
}

/** Strip control chars, neutralise delimiter lookalikes, collapse whitespace, truncate. */
export function sanitizeUntrusted(input: unknown, maxLen = 300): string {
  const s = sanitizeControlChars(String(input ?? ""))
    .replace(/<<<|>>>|DATA>>>|<\/?untrusted>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > maxLen ? s.slice(0, maxLen - 1) + "\u2026" : s;
}

export function dataBlock(label: string, body: string): string {
  return `<<<DATA ${label}\n${body}\nDATA>>>`;
}
