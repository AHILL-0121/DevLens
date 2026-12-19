"use client";

import { useEffect, useState } from "react";
import { motionOn } from "./motion";

interface Props {
  /** Lines to reveal so far (the last one is typed out). */
  steps: string[];
  /** Number of lines unlocked. Lines before the last are shown as finished. */
  reached: number;
  done: boolean;
  failed: string | null;
  seconds: number | null;
}

export function AnalysisConsole({ steps, reached, done, failed, seconds }: Props) {
  const [typed, setTyped] = useState(0);
  const current = Math.min(reached, steps.length) - 1;
  const text = steps[current] ?? "";

  // Typewriter for the newest line only. Reduced motion renders the full line at once.
  useEffect(() => {
    if (!text) return;
    if (!motionOn() || done || failed) {
      setTyped(text.length);
      return;
    }
    setTyped(0);
    let n = 0;
    const id = window.setInterval(() => {
      n += 1;
      setTyped(n);
      if (n >= text.length) window.clearInterval(id);
    }, 9);
    return () => window.clearInterval(id);
  }, [text, done, failed]);

  const shown = Math.min(reached, steps.length);
  const finished = done || !!failed;
  const progress = done ? 1 : Math.min(0.92, shown / (steps.length + 1));

  return (
    <div className="console on" role="status" aria-live="polite" aria-busy={!finished}>
      <div className="bar">
        <i style={{ ["--p" as string]: progress }} />
      </div>
      <div className="body">
        {steps.slice(0, shown).map((s, i) => {
          const isLast = i === shown - 1;
          const active = isLast && !finished;
          return (
            <div key={i}>
              <span className="ok">{active ? " " : "✓"}</span>
              <span aria-hidden={active || undefined}>{active ? s.slice(0, typed) : s}</span>
              {active && <span className="sr">{s}</span>}
              {active && <span className="caret" aria-hidden="true" />}
            </div>
          );
        })}
        {done && <div className="fin">{`Done${seconds != null ? ` in ${seconds.toFixed(1)} s` : ""}.`}</div>}
        {failed && <div className="fail">{`Failed: ${failed}`}</div>}
      </div>
    </div>
  );
}
