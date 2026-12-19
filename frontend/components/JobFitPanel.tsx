"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";

/** Response of POST /api/match: { method, score, have[], adjacent[], gap[], detail } */
interface Detail {
  skillName: string;
  closestRepo?: { name: string; url?: string; reason: string } | null;
  via?: string[];
}
interface MatchResult {
  method: "llm" | "rules";
  score: number | null;
  have: string[];
  adjacent: string[];
  gap: string[];
  requirements: Req[];
  gapDetail: Detail[];
  adjDetail: Detail[];
}

const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
function details(v: unknown): Detail[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      skillName: String(x.skillName ?? ""),
      closestRepo:
        x.closestRepo && typeof x.closestRepo === "object" ? (x.closestRepo as Detail["closestRepo"]) : null,
      via: strs(x.via),
    }))
    .filter((d) => d.skillName);
}

interface Req {
  skill: string;
  level: "must" | "nice";
  years?: number;
  raw?: string;
}
interface SavedRole {
  id: string;
  name: string;
  text: string;
}

/** A saved role stores parsed requirements, not the original text, so it is re-sent as a short synthetic description. */
function requirementsToText(reqs: Req[]): string {
  const line = (r: Req) => `- ${r.skill.replace(/[-_]/g, " ")}${r.years ? `, ${r.years}+ years` : ""}`;
  const must = reqs.filter((r) => r.level === "must").map(line);
  const nice = reqs.filter((r) => r.level !== "must").map(line);
  return ["Requirements:", ...must, ...(nice.length ? ["", "Nice to have:", ...nice] : [])].join("\n");
}
function parseReqs(v: unknown): Req[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (x): x is Record<string, unknown> =>
        !!x && typeof x === "object" && typeof (x as Record<string, unknown>).skill === "string",
    )
    .map((x) => ({
      skill: String(x.skill),
      level: x.level === "nice" ? "nice" : "must",
      ...(typeof x.years === "number" ? { years: x.years } : {}),
      ...(typeof x.raw === "string" ? { raw: x.raw.slice(0, 200) } : {}),
    }));
}
function parseRoles(d: unknown): SavedRole[] {
  const list = Array.isArray(d)
    ? d
    : d && typeof d === "object"
      ? (d as Record<string, unknown>).roles
      : null;
  if (!Array.isArray(list)) return [];
  return list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      id: String(x.id ?? x.name ?? ""),
      name: String(x.name ?? x.title ?? "Saved role"),
      text: requirementsToText(parseReqs(x.requirements)),
    }))
    .filter((r) => r.id && r.text.length > 20);
}

type State =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "ok"; r: MatchResult }
  | { kind: "unavailable"; why: string }
  | { kind: "error"; why: string };

export function JobFitPanel({ username }: { username: string }) {
  const { status } = useSession();
  const [jd, setJd] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [roles, setRoles] = useState<SavedRole[]>([]);
  const [roleName, setRoleName] = useState("");
  const [roleNote, setRoleNote] = useState<string | null>(null);
  const prev = useRef<Set<string>>(new Set());
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const loadRoles = async () => {
    try {
      const res = await fetch("/api/roles");
      if (res.ok) setRoles(parseRoles(await res.json().catch(() => null)));
    } catch {
      /* roles are optional */
    }
  };
  useEffect(() => {
    if (status === "authenticated") void loadRoles();
  }, [status]);

  const saveRole = async () => {
    setRoleNote(null);
    const reqs = state.kind === "ok" ? state.r.requirements : [];
    if (!roleName.trim() || reqs.length === 0) {
      setRoleNote("Run a match first, then name the role to save its requirements.");
      return;
    }
    try {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: roleName.trim(), requirements: reqs }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        setRoleNote((b && typeof b.error === "string" && b.error) || "Could not save the role.");
        return;
      }
      setRoleName("");
      setRoleNote("Saved.");
      await loadRoles();
    } catch {
      setRoleNote("Could not reach the server.");
    }
  };

  const run = async () => {
    if (!jd.trim()) return;
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, jobDescription: jd }),
        signal: c.signal,
      });
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        setState({ kind: "unavailable", why: "Job matching is not available on this server." });
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setState({
          kind: "error",
          why: (data && typeof data.error === "string" && data.error) || `Matching failed (${res.status}).`,
        });
        return;
      }
      const d = data?.detail;
      const r: MatchResult = {
        method: data?.method === "llm" ? "llm" : "rules",
        score: typeof data?.score === "number" ? Math.round(data.score) : null,
        have: strs(data?.have),
        adjacent: strs(data?.adjacent),
        gap: strs(data?.gap),
        requirements: [...(d?.have ?? []), ...(d?.adjacent ?? []), ...(d?.gap ?? [])]
          .map((x: { requirement?: unknown }) => x?.requirement)
          .flatMap((q: unknown) => parseReqs([q])),
        gapDetail: details(d?.gap),
        adjDetail: details(d?.adjacent),
      };
      const next = new Set([
        ...r.have.map((s) => "h" + s),
        ...r.adjacent.map((s) => "a" + s),
        ...r.gap.map((s) => "g" + s),
      ]);
      setFresh(new Set([...next].filter((k) => !prev.current.has(k))));
      prev.current = next;
      setState({ kind: "ok", r });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setState({ kind: "error", why: "Could not reach the server." });
    }
  };

  const r = state.kind === "ok" ? state.r : null;
  const chip = (kind: "h" | "a" | "g", s: string, cls: string) => (
    <span key={s} className={`chip ${cls}${fresh.has(kind + s) ? " new" : ""}`}>
      {s}
    </span>
  );
  return (
    <article className="card c12 fitcard" style={{ ["--i" as string]: 8 }} aria-labelledby="s6">
      <h3 id="s6">
        Fit against a job<small>paste any description</small>
      </h3>
      {status === "authenticated" && roles.length > 0 && (
        <div className="rolepick">
          <label htmlFor="saved-role">Saved roles</label>
          <select
            id="saved-role"
            defaultValue=""
            onChange={(e) => {
              const x = roles.find((q) => q.id === e.target.value);
              if (x) setJd(x.text);
            }}
          >
            <option value="">Choose a saved role</option>
            {roles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <label className="sr" htmlFor="jd">
        Job description
      </label>
      <textarea
        id="jd"
        value={jd}
        onChange={(e) => setJd(e.target.value)}
        maxLength={8000}
        placeholder="Paste the job description here"
      />
      <div className="fitbar">
        <button
          className="btn solid"
          type="button"
          onClick={run}
          disabled={!jd.trim() || state.kind === "busy"}
        >
          {state.kind === "busy" ? "Matching..." : "Match"}
        </button>
        {status === "authenticated" && (
          <span className="saverole">
            <label className="sr" htmlFor="role-name">
              Name for this role
            </label>
            <input
              id="role-name"
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              placeholder="Name to save these requirements"
              maxLength={60}
            />
            <button className="btn" type="button" onClick={saveRole} disabled={state.kind !== "ok"}>
              Save role
            </button>
          </span>
        )}
      </div>
      <div aria-live="polite">
        {roleNote && <p className="mode">{roleNote}</p>}
        {state.kind === "unavailable" && <p className="unavail">{state.why}</p>}
        {state.kind === "error" && (
          <p className="unavail" role="alert">
            {state.why}
          </p>
        )}
        {r && (
          <>
            <div className="fitscore">
              {r.score !== null && (
                <span className="big mono">
                  {r.score}
                  <small>/100</small>
                </span>
              )}
              <span className="mode">
                Requirements read by {r.method === "llm" ? <b>a language model</b> : <b>rules</b>}. The score
                is computed by code
                {r.method === "rules" ? "; rule-based extraction can miss unusual wording." : "."}
              </span>
            </div>
            <div className="fit three">
              <div>
                <h4>Shown in your repos · {r.have.length}</h4>
                <div className="chips">
                  {r.have.map((s) => chip("h", s, "have"))}
                  {r.have.length === 0 && <span className="empty">Nothing matched.</span>}
                </div>
              </div>
              <div>
                <h4>Adjacent · {r.adjacent.length}</h4>
                <ul className="gaps">
                  {r.adjDetail.length > 0
                    ? r.adjDetail.map((d) => (
                        <li key={d.skillName}>
                          {chip("a", d.skillName, "adj")}
                          {d.via && d.via.length > 0 && (
                            <span className="why-line">via {d.via.join(", ")}</span>
                          )}
                        </li>
                      ))
                    : r.adjacent.map((s) => <li key={s}>{chip("a", s, "adj")}</li>)}
                  {r.adjacent.length === 0 && <li className="empty">None.</li>}
                </ul>
              </div>
              <div>
                <h4>Not shown yet · {r.gap.length}</h4>
                <ul className="gaps">
                  {(r.gapDetail.length > 0 ? r.gapDetail : r.gap.map((s): Detail => ({ skillName: s }))).map(
                    (d) => (
                      <li key={d.skillName}>
                        {chip("g", d.skillName, "gap")}
                        {d.closestRepo && (
                          <span className="why-line">
                            closest repo:{" "}
                            {d.closestRepo.url ? (
                              <a href={d.closestRepo.url} target="_blank" rel="noopener noreferrer">
                                {d.closestRepo.name}
                              </a>
                            ) : (
                              d.closestRepo.name
                            )}
                            {d.closestRepo.reason ? `, ${d.closestRepo.reason}` : ""}
                          </span>
                        )}
                      </li>
                    ),
                  )}
                  {r.gap.length === 0 && <li className="empty">No gaps found.</li>}
                </ul>
              </div>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
