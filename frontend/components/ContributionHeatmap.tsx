"use client";

import { useEffect, useRef } from "react";
import type { VmHeatmap } from "@/lib/viewModel";

/** Renders only real contribution days. The caller omits this component when there is no data. */
export function ContributionHeatmap({ h }: { h: VmHeatmap }) {
  const days = h.days;
  const ref = useRef<HTMLDivElement>(null);
  // narrow screens scroll the grid; start at the most recent weeks
  useEffect(() => {
    if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth;
  }, []);
  const nonzero = days
    .map((d) => d.count)
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const q = (p: number) => nonzero[Math.min(nonzero.length - 1, Math.floor(p * nonzero.length))] ?? 1;
  const [t1, t2, t3] = [q(0.25), q(0.5), q(0.75)];
  const level = (c: number) => (c <= 0 ? 0 : c <= t1 ? 1 : c <= t2 ? 2 : c <= t3 ? 3 : 4);

  const first = Date.parse(days[0].date);
  const pad = Number.isNaN(first) ? 0 : new Date(first).getUTCDay();
  const active = h.activeDays ?? nonzero.length;
  const total = days.reduce((a, d) => a + d.count, 0);

  return (
    <article className="card c12" style={{ ["--i" as string]: 4 }} aria-labelledby="s3">
      <h3 id="s3">
        Contributions<small>last {Math.round(days.length / 7)} weeks</small>
      </h3>
      <div
        ref={ref}
        tabIndex={0}
        className="heat"
        role="img"
        aria-label={`Contribution heatmap: ${total} contributions on ${active} active days${h.longestStreak ? `, longest streak ${h.longestStreak} days` : ""}`}
      >
        {Array.from({ length: pad }, (_, i) => (
          <i key={`p${i}`} style={{ visibility: "hidden" }} />
        ))}
        {days.map((d, i) => (
          <i
            key={i}
            data-l={level(d.count)}
            title={`${d.count} on ${d.date}`}
            style={{ ["--c" as string]: Math.floor((i + pad) / 7) }}
          />
        ))}
      </div>
      <div className="foot">
        <span>
          {active} active days{h.longestStreak ? ` · longest streak ${h.longestStreak} days` : ""}
        </span>
        <span>less → more</span>
      </div>
    </article>
  );
}
