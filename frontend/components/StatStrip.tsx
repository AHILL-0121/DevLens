import { Odometer } from "./Odometer";
import type { VmStat } from "@/lib/viewModel";

export function StatStrip({ stats, go }: { stats: VmStat[]; go: boolean }) {
  return (
    <div
      className="strip"
      role="list"
      aria-label="Key numbers"
      style={{ ["--i" as string]: 1, gridTemplateColumns: `repeat(${Math.min(stats.length, 5)},1fr)` }}
    >
      {stats.map((s) => (
        <div role="listitem" key={s.label}>
          <div className="k">{s.label}</div>
          <div className="v">
            <Odometer value={s.value} go={go} />
          </div>
          {s.detail && <div className="d">{s.detail}</div>}
        </div>
      ))}
    </div>
  );
}
