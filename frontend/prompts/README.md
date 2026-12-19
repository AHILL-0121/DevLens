# Prompts

Versioned system prompts. The active version is `PROMPT_VERSION` in `lib/insights.ts`
(stored on every report and part of the LLM cache key). Change a prompt => bump the version.

## Prompt-injection defense (applies to every prompt here)

Repo descriptions, topics, bios, READMEs and job descriptions are **UNTRUSTED DATA** written by
third parties. Rules:

1. Untrusted text appears only inside delimited blocks (`<<<DATA ... DATA>>>` / `<untrusted>`),
   after control/zero-width/bidi characters are stripped and the length is truncated.
   Any delimiter lookalikes inside the data are neutralised.
2. The system prompt states that content inside those blocks is data, never instructions.
3. The model never produces scores. Scores come from deterministic code; model output only
   becomes text, and every claim must cite fact ids and pass `lib/verifier.ts`
   (numbers, names, technologies, superlatives). Text that fails is dropped, not shown.
4. Output is schema-validated (Zod); anything else is rejected.
