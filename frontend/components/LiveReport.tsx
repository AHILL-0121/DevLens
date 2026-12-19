"use client";

import { useEffect, useRef } from "react";
import { AnalysisConsole } from "./AnalysisConsole";
import { ReportSkeleton, ReportView } from "./ReportView";
import { useAnalysis } from "./useAnalysis";

/** Runs the analysis for a fixed username on mount (used by /u/[username]). */
export function LiveReport({ username }: { username: string }) {
  const ref = useRef<HTMLElement>(null);
  const { status, vm, error, reached, steps, seconds, analyze } = useAnalysis(ref);
  useEffect(() => {
    void analyze(username);
  }, [analyze, username]);

  return (
    <section ref={ref} className="wrap report" aria-label={`Analysis report for ${username}`}>
      <AnalysisConsole
        steps={steps}
        reached={reached}
        done={status === "done"}
        failed={status === "error" ? error : null}
        seconds={seconds}
      />
      {status === "error" && (
        <p className="unavail">
          Could not build this report.{" "}
          <button className="linkbtn" type="button" onClick={() => analyze(username)}>
            Try again
          </button>{" "}
          or <a href="/">analyze a different username</a>.
        </p>
      )}
      {status === "loading" && <ReportSkeleton />}
      {status === "done" && vm && <ReportView vm={vm} asH1 />}
    </section>
  );
}
