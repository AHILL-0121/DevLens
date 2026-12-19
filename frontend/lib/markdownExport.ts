import type { ReportViewModel } from "@/lib/viewModel";

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** Plain Markdown version of a report. Only includes sections the report actually has. */
export function reportToMarkdown(vm: ReportViewModel): string {
  const out: string[] = [`# ${vm.name ?? vm.login} (@${vm.login})`, ""];
  if (vm.bio) out.push(vm.bio, "");
  out.push(`GitHub: ${vm.profileUrl}`, "");
  if (vm.headline) out.push(`> ${vm.headline}`, "");
  if (vm.about) out.push("## About", "", vm.about, "");

  if (vm.strength) {
    const s = vm.strength;
    out.push(`## ${s.legacy ? "Profile score" : "Profile strength"}: ${s.total}/${s.max}`, "");
    if (s.components.length) {
      out.push(
        "| Part | Points |",
        "| --- | --- |",
        ...s.components.map((c) => `| ${esc(c.name)} | ${c.points}/${c.max} |`),
        "",
      );
    }
    if (s.rubricVersion) out.push(`Rubric: ${s.rubricVersion}.`, "");
  }
  if (vm.seniority) {
    out.push(`## Seniority signal: ${vm.seniority.range}`, "");
    out.push(
      `Confidence: ${vm.seniority.confidenceLabel ?? `${Math.round(vm.seniority.confidence * 100)}%`}. This is a hedge from public data, not a verdict.`,
      "",
    );
    out.push(...vm.seniority.reasons.map((r) => `- ${r}`), "");
  }
  if (vm.stats?.length) {
    out.push(
      "## Numbers",
      "",
      ...vm.stats.map((s) => `- ${s.label}: ${s.value}${s.detail ? ` (${s.detail})` : ""}`),
      "",
    );
  }
  if (vm.languages?.length) {
    out.push(
      `## Languages${vm.languagesBasis ? ` (${vm.languagesBasis})` : ""}`,
      "",
      ...vm.languages.map((l) => `- ${l.name}: ${l.pct}%`),
      "",
    );
  }
  if (vm.repos?.length) {
    out.push("## Repositories", "");
    for (const r of vm.repos) {
      const link = r.url ? `[${r.name}](${r.url})` : r.name;
      out.push(
        `- ${link}, ${r.stars} stars${r.language ? `, ${r.language}` : ""}${r.description ? `. ${r.description}` : ""}`,
      );
    }
    out.push("");
  }
  if (vm.bullets?.length) {
    out.push("## Highlights", "");
    for (const b of vm.bullets) {
      const ev = b.cites.length
        ? ` _(evidence: ${b.cites.map((c) => (c.url ? `[${c.label}](${c.url})` : c.label)).join(", ")})_`
        : "";
      out.push(`- ${b.text}${ev}`);
    }
    out.push("");
  }
  if (vm.repoDoctor?.length) {
    out.push("## Repo doctor", "");
    for (const d of vm.repoDoctor) {
      out.push(
        `- ${d.repo}: ${d.missing.map((m) => `${m.item}${m.points ? ` (+${m.points})` : ""}`).join(", ")}`,
      );
    }
    out.push("");
  }
  if (vm.moves?.length) {
    out.push(
      "## Next moves",
      "",
      ...vm.moves.map((m) => `- ${m.text}${m.points ? ` (+${m.points})` : ""}`),
      "",
    );
  }
  if (vm.roadmap?.length) out.push("## Roadmap", "", ...vm.roadmap.map((r, i) => `${i + 1}. ${r}`), "");
  out.push(
    vm.insightMode === "llm"
      ? `_Text written by ${vm.model ?? "a language model"} from the facts above._`
      : "_Text generated from templates, not an AI model._",
  );
  return (
    out
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trimEnd() + "\n"
  );
}

/** README badge snippet. */
export function badgeMarkdown(login: string, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  return `[![DevLens profile strength](${base}/api/badge/${login})](${base}/u/${login})`;
}
