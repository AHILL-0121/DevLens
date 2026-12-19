"use client";

import { useEffect, useState } from "react";
import { CopyButton } from "./CopyButton";
import { badgeMarkdown } from "@/lib/markdownExport";
import { SITE_URL } from "@/lib/clientFormat";
import type { VmDoctorItem, VmPinned, VmProfileReadme, VmSeniority } from "@/lib/viewModel";

/** Seniority is shown as a hedged range with its reasons. The confidence caveat is part of the card, not a footnote. */
export function SeniorityCard({ s, solo }: { s: VmSeniority; solo?: boolean }) {
  const pct = Math.round(s.confidence * 100);
  const level =
    s.confidence >= 0.7
      ? "Fairly confident"
      : s.confidence >= 0.4
        ? "Moderately confident"
        : "Low confidence";
  // The API gives a word, not a percentage, so do not invent a number for it.
  const how = s.confidenceLabel ? `${level}.` : `${level} (${pct}%).`;
  return (
    <article
      className={`card ${solo ? "c12" : "c5"}`}
      style={{ ["--i" as string]: 3 }}
      aria-labelledby="s-sen"
    >
      <h3 id="s-sen">
        Seniority signal<small>a range, not a verdict</small>
      </h3>
      <p className="range">{s.range}</p>
      <p className="hedge">
        {how} Public repositories show only part of someone&rsquo;s work: private code, team size and scope of
        ownership are not visible here. Treat this as a rough read.
      </p>
      {s.reasons.length > 0 && (
        <ul className="reasons">
          {s.reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function RepoDoctor({ items, solo }: { items: VmDoctorItem[]; solo?: boolean }) {
  return (
    <article
      className={`card ${solo ? "c12" : "c7"}`}
      style={{ ["--i" as string]: 4 }}
      aria-labelledby="s-doc"
    >
      <h3 id="s-doc">
        Repo doctor<small>what each fix is worth</small>
      </h3>
      <ul className="doctor">
        {items.map((d) => (
          <li key={d.repo}>
            <div className="dh">
              <b>{d.repo}</b>
              {d.expectedPoints !== undefined && (
                <span className="mono">+{d.expectedPoints} pts if fixed</span>
              )}
            </div>
            <div className="checks">
              {d.missing.map((m) => (
                <span key={m.item} className="tg no">
                  <span className="sr">missing </span>
                  {m.item}
                  {m.points ? ` (+${m.points})` : ""}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function ProfileReadmeCard({ r, login }: { r: VmProfileReadme; login: string }) {
  return (
    <article className="card c6" style={{ ["--i" as string]: 6 }} aria-labelledby="s-readme">
      <h3 id="s-readme">
        Profile README<small>{r.exists ? "found" : r.exists === false ? "not found" : "not checked"}</small>
      </h3>
      {r.exists ? (
        <p className="about">
          <span className="mono">
            {login}/{r.repoName}
          </span>{" "}
          exists. Ideas to strengthen it:
        </p>
      ) : r.exists === null ? (
        <p className="about">
          Could not check for{" "}
          <span className="mono">
            {login}/{r.repoName}
          </span>
          . Ideas for a profile README:
        </p>
      ) : (
        <p className="about">
          A repo named{" "}
          <span className="mono">
            {login}/{r.repoName}
          </span>{" "}
          shows its README at the top of your profile. You do not have one yet.
        </p>
      )}
      {r.suggestions.length > 0 && (
        <ul className="roadmap">
          {r.suggestions.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function PinnedRepos({ items }: { items: VmPinned[] }) {
  return (
    <article className="card c6" style={{ ["--i" as string]: 6 }} aria-labelledby="s-pins">
      <h3 id="s-pins">Repos worth pinning</h3>
      <ul className="roadmap">
        {items.map((p) => (
          <li key={p.name}>
            {p.url ? (
              <a href={p.url} target="_blank" rel="noopener noreferrer">
                {p.name}
              </a>
            ) : (
              <b>{p.name}</b>
            )}
            {p.reason ? `: ${p.reason}` : ""}
          </li>
        ))}
      </ul>
    </article>
  );
}

export function AboutRoadmap({ about, roadmap }: { about?: string; roadmap?: string[] }) {
  return (
    <article className="card c12" style={{ ["--i" as string]: 6 }} aria-labelledby="s-about">
      <h3 id="s-about">{about && roadmap ? "About and roadmap" : about ? "About" : "Roadmap"}</h3>
      <div className="two">
        {about && (
          <div>
            <h4 className="sub-h">Profile blurb</h4>
            <p className="about">{about}</p>
            <CopyButton text={about} label="Copy About text">
              Copy blurb
            </CopyButton>
          </div>
        )}
        {roadmap && (
          <div>
            <h4 className="sub-h">Suggested roadmap</h4>
            <ol className="roadmap">
              {roadmap.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </article>
  );
}

interface Pt {
  t: number;
  label: string;
  v: number;
}

function parseHistory(data: unknown): Pt[] {
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object"
      ? ((data as Record<string, unknown>).points ??
        (data as Record<string, unknown>).history ??
        (data as Record<string, unknown>).trend)
      : null;
  if (!Array.isArray(list)) return [];
  const out: Pt[] = [];
  for (const p of list) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const when = o.date ?? o.at ?? o.createdAt ?? o.generatedAt;
    const v = o.score ?? o.total ?? o.strength ?? o.atsScore;
    const t = typeof when === "string" || typeof when === "number" ? Date.parse(String(when)) : NaN;
    if (typeof v === "number" && Number.isFinite(t))
      out.push({ t, v, label: new Date(t).toISOString().slice(0, 10) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Small plain-SVG line chart. Renders nothing unless /api/history returns at least two points. */
export function HistoryTrend({ login }: { login: string }) {
  const [pts, setPts] = useState<Pt[]>([]);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(`/api/history/${encodeURIComponent(login)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) =>
        setPts(
          d && typeof d === "object" && (d as { comparable?: boolean }).comparable === false
            ? []
            : parseHistory(d),
        ),
      )
      .catch(() => setPts([]));
    return () => ctl.abort();
  }, [login]);
  if (pts.length < 2) return null;

  const W = 560,
    H = 140,
    px = 28,
    py = 16;
  const t0 = pts[0].t,
    t1 = pts[pts.length - 1].t || t0 + 1;
  const lo = Math.max(0, Math.min(...pts.map((p) => p.v)) - 5),
    hi = Math.min(100, Math.max(...pts.map((p) => p.v)) + 5);
  const x = (t: number) => px + ((t - t0) / Math.max(1, t1 - t0)) * (W - px * 2);
  const y = (v: number) => H - py - ((v - lo) / Math.max(1, hi - lo)) * (H - py * 2);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const first = pts[0],
    last = pts[pts.length - 1];
  const delta = last.v - first.v;
  return (
    <article className="card c12" style={{ ["--i" as string]: 7 }} aria-labelledby="s-trend">
      <h3 id="s-trend">
        Profile strength over time<small>{pts.length} saved analyses</small>
      </h3>
      <svg
        className="trend"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Profile strength went from ${first.v} on ${first.label} to ${last.v} on ${last.label}.`}
      >
        <line x1={px} x2={W - px} y1={H - py} y2={H - py} className="axis" />
        <path d={d} className="ln" />
        {pts.map((p) => (
          <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r="3.5" className="dot" />
        ))}
        <text x={px} y={H - 2} className="tx">
          {first.label}
        </text>
        <text x={W - px} y={H - 2} className="tx" textAnchor="end">
          {last.label}
        </text>
        <text x={x(first.t)} y={y(first.v) - 8} className="tx" textAnchor="start">
          {first.v}
        </text>
        <text x={x(last.t)} y={y(last.v) - 8} className="tx" textAnchor="end">
          {last.v}
        </text>
      </svg>
      <p className="foot">
        <span>
          {delta === 0 ? "No change" : `${delta > 0 ? "+" : ""}${delta} points`} since {first.label}
        </span>
      </p>
    </article>
  );
}

export function BadgeSnippet({ login }: { login: string }) {
  const md = badgeMarkdown(login, SITE_URL);
  return (
    <article className="card c12 noprint" style={{ ["--i" as string]: 9 }} aria-labelledby="s-badge">
      <h3 id="s-badge">
        Add a badge to your README<small>updates when you re-analyze</small>
      </h3>
      <pre className="snippet" tabIndex={0} aria-label="Badge markdown">
        <code>{md}</code>
      </pre>
      <CopyButton text={md} label="Copy badge Markdown">
        Copy snippet
      </CopyButton>
    </article>
  );
}
