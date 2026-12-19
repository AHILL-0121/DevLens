"use client";

import { useEffect, useRef, useState } from "react";
import { validateUsername } from "@/lib/clientFormat";

/** Mirrors CompareResult from lib/compare.ts (POST /api/compare). Everything is read defensively. */
interface Who {
  login: string;
  name: string | null;
  avatar: string;
  seniority?: { range?: string; confidence?: number | string };
}
interface Skill {
  id: string;
  name: string;
  category?: string;
}
interface Cmp {
  a: Who;
  b: Who;
  stats: { label: string; a: number | null; b: number | null }[];
  strength: {
    a: number;
    b: number;
    components: { id: string; name: string; max: number; a: number; b: number }[];
  };
  languages: { a: { name: string; pct: number }[]; b: { name: string; pct: number }[] };
  skills: { shared: Skill[]; onlyA: Skill[]; onlyB: Skill[] };
  roles: { a: { role: string; score: number }[]; b: { role: string; score: number }[] };
  differences: string[];
}

type State = { kind: "idle" } | { kind: "busy" } | { kind: "ok"; r: Cmp } | { kind: "error"; why: string };

function valid(d: unknown): d is Cmp {
  const o = d as Partial<Cmp> | null;
  return (
    !!o &&
    !!o.a &&
    !!o.b &&
    !!o.strength &&
    Array.isArray(o.strength.components) &&
    !!o.skills &&
    Array.isArray(o.skills.shared)
  );
}

export function CompareView({ initialA = "", initialB = "" }: { initialA?: string; initialB?: string }) {
  const [a, setA] = useState(initialA);
  const [b, setB] = useState(initialB);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [err, setErr] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = async (ua = a, ub = b) => {
    const bad = validateUsername(ua) ?? validateUsername(ub);
    if (bad) {
      setErr(bad);
      return;
    }
    if (ua.trim().toLowerCase() === ub.trim().toLowerCase()) {
      setErr("Pick two different usernames.");
      return;
    }
    setErr(null);
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    setState({ kind: "busy" });
    window.history.replaceState(
      null,
      "",
      `/compare?a=${encodeURIComponent(ua.trim())}&b=${encodeURIComponent(ub.trim())}`,
    );
    try {
      const res = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ a: ua.trim(), b: ub.trim() }),
        signal: c.signal,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setState({
          kind: "error",
          why:
            res.status === 404 && !(body && body.error)
              ? "Comparison is not available on this server."
              : res.status >= 500
                ? "The comparison service is unavailable right now. Try again shortly."
                : (body && typeof body.error === "string" && body.error) || "Comparison failed.",
        });
        return;
      }
      if (!valid(body)) {
        setState({ kind: "error", why: "The server returned an unexpected response." });
        return;
      }
      setState({ kind: "ok", r: body });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setState({ kind: "error", why: "Could not reach the server." });
    }
  };
  useEffect(() => {
    if (initialA && initialB)
      void run(initialA, initialB); /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  return (
    <>
      <form
        className="cmpform"
        role="search"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <div>
          <label htmlFor="ca">First username</label>
          <input
            id="ca"
            className="textin"
            value={a}
            onChange={(e) => setA(e.target.value)}
            placeholder="octocat"
            maxLength={39}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        <span className="vs mono" aria-hidden="true">
          vs
        </span>
        <div>
          <label htmlFor="cb">Second username</label>
          <input
            id="cb"
            className="textin"
            value={b}
            onChange={(e) => setB(e.target.value)}
            placeholder="torvalds"
            maxLength={39}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        <button className="btn solid" type="submit" disabled={state.kind === "busy"}>
          {state.kind === "busy" ? "Comparing..." : "Compare"}
        </button>
      </form>
      <div aria-live="polite">
        {err && (
          <p className="err" role="alert" style={{ minHeight: 0 }}>
            {err}
          </p>
        )}
        {state.kind === "busy" && <p className="hint mono">Reading both profiles from GitHub...</p>}
        {state.kind === "error" && (
          <p className="unavail" role="alert">
            {state.why}
          </p>
        )}
      </div>
      {state.kind === "ok" && <Result r={state.r} />}
    </>
  );
}

const fmt = (n: number | null) => (n === null ? "n/a" : n.toLocaleString("en-US"));

function Result({ r }: { r: Cmp }) {
  const { a, b } = r;
  const side = (w: Who, score: number) => (
    <article className="card cmphead">
      <h2 className="plain-h">
        <a href={`/u/${w.login}`}>@{w.login}</a>
        {w.name ? <span className="hint"> {w.name}</span> : null}
      </h2>
      <p className="big mono">
        {score}
        <small>/100</small>
      </p>
      {w.seniority?.range && (
        <p className="hint">
          Seniority signal: {w.seniority.range}
          {typeof w.seniority.confidence === "string"
            ? ` (${w.seniority.confidence} confidence, a rough read)`
            : typeof w.seniority.confidence === "number"
              ? ` (confidence ${Math.round((w.seniority.confidence > 1 ? w.seniority.confidence / 100 : w.seniority.confidence) * 100)}%, a rough read)`
              : ""}
        </p>
      )}
    </article>
  );
  return (
    <div className="cmpres">
      {r.differences?.length > 0 && (
        <ul className="diffs" aria-label="Main differences">
          {r.differences.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
      <div className="cmpgrid">
        {side(a, r.strength.a)}
        {side(b, r.strength.b)}
      </div>

      <article className="card" aria-labelledby="cmp-parts">
        <h3 id="cmp-parts">Strength components</h3>
        <div className="tw">
          <table>
            <caption className="sr">
              Profile strength components for @{a.login} and @{b.login}
            </caption>
            <thead>
              <tr>
                <th scope="col">Part</th>
                <th scope="col">@{a.login}</th>
                <th scope="col">@{b.login}</th>
                <th scope="col">Difference</th>
              </tr>
            </thead>
            <tbody>
              {r.strength.components.map((c) => {
                const d = Math.round((c.a - c.b) * 10) / 10;
                return (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="mono">
                      {c.a}/{c.max}
                    </td>
                    <td className="mono">
                      {c.b}/{c.max}
                    </td>
                    <td className="mono">
                      {d === 0 ? "equal" : `${d > 0 ? a.login : b.login} +${Math.abs(d)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>

      {r.stats?.length > 0 && (
        <article className="card" aria-labelledby="cmp-stats">
          <h3 id="cmp-stats">Numbers</h3>
          <div className="tw">
            <table>
              <caption className="sr">Counts for each profile</caption>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col">@{a.login}</th>
                  <th scope="col">@{b.login}</th>
                </tr>
              </thead>
              <tbody>
                {r.stats.map((s) => (
                  <tr key={s.label}>
                    <td>{s.label}</td>
                    <td className="mono">{fmt(s.a)}</td>
                    <td className="mono">{fmt(s.b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}

      <article className="card" aria-labelledby="cmp-skills">
        <h3 id="cmp-skills">Skills with repo evidence</h3>
        <div className="fit three">
          <div>
            <h4>
              Only @{a.login} · {r.skills.onlyA.length}
            </h4>
            <div className="chips">
              {r.skills.onlyA.map((s) => (
                <span key={s.id} className="chip have">
                  {s.name}
                </span>
              ))}
              {r.skills.onlyA.length === 0 && <span className="empty">None.</span>}
            </div>
          </div>
          <div>
            <h4>Shared · {r.skills.shared.length}</h4>
            <div className="chips">
              {r.skills.shared.map((s) => (
                <span key={s.id} className="chip adj">
                  {s.name}
                </span>
              ))}
              {r.skills.shared.length === 0 && <span className="empty">None.</span>}
            </div>
          </div>
          <div>
            <h4>
              Only @{b.login} · {r.skills.onlyB.length}
            </h4>
            <div className="chips">
              {r.skills.onlyB.map((s) => (
                <span key={s.id} className="chip have">
                  {s.name}
                </span>
              ))}
              {r.skills.onlyB.length === 0 && <span className="empty">None.</span>}
            </div>
          </div>
        </div>
      </article>

      <article className="card" aria-labelledby="cmp-lang">
        <h3 id="cmp-lang">Languages and closest roles</h3>
        <div className="cmpgrid">
          {(
            [
              [a, r.languages?.a, r.roles?.a],
              [b, r.languages?.b, r.roles?.b],
            ] as const
          ).map(([w, langs, roles]) => (
            <div key={w.login}>
              <h4 className="sub-h">@{w.login}</h4>
              <ul className="plainlist mono">
                {(langs ?? []).slice(0, 6).map((l) => (
                  <li key={l.name}>
                    {l.name} {l.pct}%
                  </li>
                ))}
                {(!langs || langs.length === 0) && <li>No language data</li>}
              </ul>
              {roles && roles.length > 0 && (
                <p className="hint" style={{ marginTop: 10 }}>
                  Closest roles:{" "}
                  {roles
                    .slice(0, 3)
                    .map((x) => `${x.role} (${x.score})`)
                    .join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}
