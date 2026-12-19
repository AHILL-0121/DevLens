import type { VmLanguage } from "@/lib/viewModel";

const COLORS = ["#19D3C5", "var(--ink)", "#AEBFC7", "#795C4E", "var(--line-strong)"];

export function LanguageBar({ languages, basis }: { languages: VmLanguage[]; basis?: string }) {
  const total = languages.reduce((a, l) => a + l.pct, 0) || 1;
  const sorted = languages.slice().sort((a, b) => b.pct - a.pct);
  const top = sorted.slice(0, 4).map((l) => ({ name: l.name, pct: (l.pct / total) * 100 }));
  const rest = sorted.slice(4).reduce((a, l) => a + l.pct, 0);
  if (rest > 0) top.push({ name: "Other", pct: (rest / total) * 100 });
  const label = top.map((l) => `${l.name} ${Math.round(l.pct)} percent`).join(", ");
  return (
    <article className="card c5" style={{ ["--i" as string]: 3 }} aria-labelledby="s2">
      <h3 id="s2">Languages{basis && <small>{basis}</small>}</h3>
      <div className="lang" role="img" aria-label={label}>
        {top.map((l, i) => (
          <i
            key={l.name}
            style={{ ["--w" as string]: `${l.pct}%`, ["--c" as string]: COLORS[i], ["--k" as string]: i }}
          />
        ))}
      </div>
      <ul className="legend">
        {top.map((l, i) => (
          <li key={l.name} style={{ ["--c" as string]: COLORS[i] }}>
            <span>{l.name}</span>
            <b>{Math.round(l.pct)}%</b>
          </li>
        ))}
      </ul>
    </article>
  );
}
