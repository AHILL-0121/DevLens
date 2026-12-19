"use client";

import { useEffect, useRef } from "react";
import { CommandInput } from "@/components/CommandInput";
import { HeroPanel } from "@/components/HeroPanel";
import { AnalysisConsole } from "@/components/AnalysisConsole";
import { ReportView, ReportSkeleton } from "@/components/ReportView";
import { useAnalysis } from "@/components/useAnalysis";

const WORDS = ["Your", "repos,", "read", "honestly."];

export default function HomePage() {
  const report = useRef<HTMLElement>(null);
  // After a successful run the address bar becomes /u/<name> (no reload), so the result can be shared.
  const { status, vm, error, reached, steps, seconds, analyze } = useAnalysis(report, (login) => {
    window.history.replaceState(null, "", `/u/${encodeURIComponent(login)}`);
  });
  const busy = status === "loading";
  const showReport = status !== "idle";

  // /?u=name (and legacy links) start an analysis on load.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search).get("u");
    if (u && /^[A-Za-z0-9-]{1,39}$/.test(u)) void analyze(u);
  }, [analyze]);

  return (
    <main id="main">
      <section className="wrap hero" aria-labelledby="h">
        <div>
          <p className="eyebrow">
            ~/devlens <span style={{ color: "var(--accent-text)" }}>$</span> review --profile
          </p>
          <h1 id="h">
            <span className="sr">Your repos, read honestly.</span>
            {WORDS.map((w, i) => (
              <span className="w" aria-hidden="true" key={w}>
                <span style={{ ["--k" as string]: i }} className={i === 3 ? "acc" : undefined}>
                  {w}
                </span>
              </span>
            ))}
          </h1>
          <p className="lede">
            Paste a username. DevLens reads public repositories, scores what it can measure, and ties every
            claim to the repo it came from. Nothing it can&rsquo;t back up.
          </p>
          <CommandInput
            busy={busy}
            apiError={status === "error" ? error : null}
            onSubmit={(u) => analyze(u)}
          />
        </div>
        <HeroPanel vm={vm} />
      </section>

      {showReport && (
        <section ref={report} className="wrap report" id="report" aria-label="Analysis report">
          <AnalysisConsole
            steps={steps}
            reached={reached}
            done={status === "done"}
            failed={status === "error" ? error : null}
            seconds={seconds}
          />
          {status === "loading" && <ReportSkeleton />}
          {status === "done" && vm && <ReportView vm={vm} />}
        </section>
      )}

      <section className="wrap how" id="how" aria-labelledby="how-h">
        <h2 id="how-h">How it scores</h2>
        <ul>
          <li>
            Scores come from fixed rules in code, over data GitHub returns for public repositories. A model
            does not pick the number.
          </li>
          <li>
            Every sentence in a report names the repo or metric it came from. Skills with no evidence are left
            out.
          </li>
          <li>
            Generated text is labelled: written by an LLM only when one actually ran, otherwise it is marked
            as template output.
          </li>
          <li>Private repositories and private contributions are not read.</li>
        </ul>
      </section>
    </main>
  );
}
