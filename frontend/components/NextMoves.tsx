import { Odometer } from "./Odometer";
import type { VmMove, VmStrength } from "@/lib/viewModel";

const WORDS = [
  "Zero",
  "One change gets",
  "Two changes get",
  "Three changes get",
  "Four changes get",
  "Five changes get",
];

export function NextMoves({
  moves,
  strength,
  reachable,
  go,
}: {
  moves: VmMove[];
  strength?: VmStrength;
  reachable?: number;
  go: boolean;
}) {
  return (
    <article className="card end" style={{ ["--i" as string]: 8 }} aria-labelledby="s7">
      {reachable !== undefined && strength && (
        <div>
          <div className="big">
            <Odometer value={reachable} go={go} />
          </div>
          <div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>
            reachable score, if all are done
          </div>
        </div>
      )}
      <div style={reachable === undefined ? { gridColumn: "1 / -1" } : undefined}>
        <h3 id="s7" style={{ marginBottom: 10 }}>
          {reachable !== undefined && strength
            ? `${moves.length <= 5 ? WORDS[moves.length] : `${moves.length} changes get`} you from ${strength.total} to ${reachable}`
            : "Next moves"}
        </h3>
        <ul>
          {moves.map((m, i) => (
            <li key={i}>
              {m.points ? <b>+{m.points}</b> : <b>&gt;</b>}
              {m.text}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
