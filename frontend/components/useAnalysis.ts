"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motionOn } from "./motion";
import { pushRecent } from "@/lib/clientFormat";
import { toViewModel, type ReportViewModel } from "@/lib/viewModel";

export type Status = "idle" | "loading" | "done" | "error";

/** Runs POST /api/analyze and exposes progress for AnalysisConsole. Shared by the home page and /u/[username]. */
export function useAnalysis(scrollTo: React.RefObject<HTMLElement>, onDone?: (login: string) => void) {
  const [status, setStatus] = useState<Status>("idle");
  const [vm, setVm] = useState<ReportViewModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reached, setReached] = useState(0);
  const [steps, setSteps] = useState<string[]>([]);
  const [seconds, setSeconds] = useState<number | null>(null);
  const run = useRef<{ ctl: AbortController; timer: number } | null>(null);

  const cancel = () => {
    if (run.current) {
      run.current.ctl.abort();
      window.clearInterval(run.current.timer);
      run.current = null;
    }
  };
  useEffect(() => cancel, []);

  const [runId, setRunId] = useState(0);
  // Runs after the commit, so the report section exists even on the first analysis.
  useEffect(() => {
    if (runId === 0) return;
    scrollTo.current?.scrollIntoView({ behavior: motionOn() ? "smooth" : "auto", block: "start" });
  }, [runId, scrollTo]);

  const analyze = useCallback(async (username: string) => {
    cancel(); // a new analysis interrupts the previous one
    const ctl = new AbortController();
    const t0 = performance.now();
    setStatus("loading");
    setVm(null);
    setError(null);
    setSeconds(null);
    setSteps([
      `POST /api/analyze  @${username}`,
      "Fetching profile and public repositories from GitHub",
      "Counting languages and checking repository signals",
      "Scoring the profile",
      "Writing the summary",
    ]);
    setReached(1);
    // The report section may not be mounted yet (first run); the effect below scrolls once it is.
    setRunId((n) => n + 1);

    // The API is one request with no progress events, so these lines are an honest sketch of the phases
    // the server goes through, advanced on a timer while the request is pending. The last phase is never
    // marked done until the response actually arrives.
    const timer = window.setInterval(() => setReached((r) => Math.min(r + 1, 5)), 1300);
    run.current = { ctl, timer };

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, saveReport: false }),
        signal: ctl.signal,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          res.status === 404
            ? `No GitHub user named @${username}.`
            : res.status === 429
              ? "Too many requests or GitHub rate limit reached. Try again in a few minutes."
              : res.status >= 500
                ? "The analysis service is unavailable right now. Try again shortly."
                : (body && typeof body.error === "string" && body.error) || "Analysis failed.",
        );
      }
      if (ctl.signal.aborted) return;
      window.clearInterval(timer);
      setReached(5);
      setSeconds((performance.now() - t0) / 1000);
      const model = toViewModel(body);
      setVm(model);
      setStatus("done");
      pushRecent(model.login);
      onDone?.(model.login);
    } catch (e) {
      if ((e as Error).name === "AbortError" || ctl.signal.aborted) return;
      window.clearInterval(timer);
      setError(e instanceof TypeError ? "Could not reach the server." : (e as Error).message);
      setStatus("error");
    } finally {
      if (run.current?.ctl === ctl) run.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { status, vm, error, reached, steps, seconds, analyze };
}
