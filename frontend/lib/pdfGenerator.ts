import jsPDF from "jspdf";
import { isLatin1 } from "@/lib/clientFormat";
import type { ReportViewModel } from "@/lib/viewModel";

/**
 * Exports the report. This module is only ever loaded through a dynamic import on click,
 * so jsPDF stays out of the first-load bundle.
 *
 * jsPDF's built-in Helvetica only covers Latin-1. If any text we would print falls outside it
 * (CJK, Cyrillic, emoji...), we fall back to window.print() with the print stylesheet, which
 * uses the browser's own fonts and "Save as PDF". Returns which path was used.
 */
export async function exportReportPdf(vm: ReportViewModel): Promise<"pdf" | "print"> {
  const texts = [
    vm.name,
    vm.login,
    vm.bio,
    vm.location,
    vm.headline,
    ...(vm.bullets ?? []).flatMap((b) => [b.text, ...b.cites.map((c) => c.label)]),
    ...(vm.repos ?? []).flatMap((r) => [r.name, r.description ?? ""]),
  ].filter((t): t is string => !!t);
  if (!texts.every(isLatin1)) {
    window.print();
    return "print";
  }

  const pdf = new jsPDF("p", "mm", "a4");
  const W = pdf.internal.pageSize.getWidth();
  const margin = 15;
  let y = margin;

  const ensure = (h: number) => {
    if (y + h > 282) {
      pdf.addPage();
      y = margin;
    }
  };
  const para = (text: string, size = 10, bold = false, indent = 0) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lines: string[] = pdf.splitTextToSize(text, W - margin * 2 - indent);
    ensure(lines.length * size * 0.42);
    pdf.text(lines, margin + indent, y);
    y += lines.length * size * 0.42 + 1.5;
  };
  const heading = (t: string) => {
    y += 3;
    ensure(10);
    para(t.toUpperCase(), 11, true);
    pdf.setDrawColor(120);
    pdf.line(margin, y - 1, W - margin, y - 1);
    y += 2;
  };

  para(vm.name ?? vm.login, 20, true);
  para([`github.com/${vm.login}`, vm.location, vm.website].filter(Boolean).join("  |  "), 9);
  if (vm.bio) para(vm.bio, 10);

  if (vm.strength) {
    heading(vm.strength.legacy ? "Profile score (legacy heuristic)" : "Profile strength");
    para(
      `${vm.strength.total} / ${vm.strength.max}${vm.strength.rubricVersion ? `  (${vm.strength.rubricVersion})` : ""}`,
      12,
      true,
    );
    vm.strength.components.forEach((c) => para(`${c.name}: ${c.points}/${c.max}`, 9.5, false, 3));
  }
  if (vm.bullets?.length) {
    heading("Highlights");
    vm.bullets.forEach((b) => {
      para(`- ${b.text}`, 10, false, 2);
      if (b.cites.length) para(`  Evidence: ${b.cites.map((c) => c.label).join(", ")}`, 8.5, false, 4);
    });
    para(
      vm.insightMode === "llm"
        ? `Text written by ${vm.model ?? "an LLM"}.`
        : "Text generated from templates, not an AI model.",
      8,
    );
  }
  if (vm.repos?.length) {
    heading("Repositories");
    vm.repos
      .slice(0, 8)
      .forEach((r) =>
        para(`${r.name} (${r.stars} stars)${r.description ? ` - ${r.description}` : ""}`, 9.5, false, 2),
      );
  }
  if (vm.languages?.length) {
    heading("Languages");
    para(
      vm.languages
        .slice(0, 8)
        .map((l) => `${l.name} ${Math.round(l.pct)}%`)
        .join(", "),
      9.5,
    );
  }

  pdf.save(`devlens-${vm.login}.pdf`);
  return "pdf";
}
