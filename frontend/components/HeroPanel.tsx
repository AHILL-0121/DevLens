"use client";

import { useMemo, useRef } from "react";
import { motionOn } from "./motion";
import type { ReportViewModel } from "@/lib/viewModel";

/** Decorative contour art, generated from a fixed seed. It encodes no data. */
function buildContours() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mk = (n: number, cx: number, cy: number, r0: number, dr: number, wob: number) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const N = 72,
        r = r0 + i * dr,
        ph = rnd() * 6,
        ph2 = rnd() * 6;
      let d = "";
      for (let k = 0; k <= N; k++) {
        const a = (k / N) * Math.PI * 2;
        const rr =
          r * (1 + wob * (Math.sin(a * 3 + ph) * 0.6 + Math.sin(a * 5 + ph2) * 0.4) * (1 + i * 0.04));
        d +=
          (k ? "L" : "M") +
          (cx + Math.cos(a) * rr * 1.12).toFixed(1) +
          " " +
          (cy + Math.sin(a) * rr * 0.92).toFixed(1);
      }
      out.push(d + "Z");
    }
    return out;
  };
  return { l2: mk(12, 210, 200, 20, 17, 0.09), l1: mk(8, 170, 170, 14, 21, 0.13) };
}

export function HeroPanel({ vm }: { vm: ReportViewModel | null }) {
  const c = useMemo(buildContours, []);
  const l1 = useRef<SVGGElement>(null);
  const l2 = useRef<SVGGElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const onMove = (e: React.PointerEvent) => {
    if (!motionOn() || !box.current || !l1.current || !l2.current) return;
    const b = box.current.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width - 0.5,
      y = (e.clientY - b.top) / b.height - 0.5;
    l1.current.style.transform = `translate(${x * -26}px,${y * -26}px)`;
    l2.current.style.transform = `translate(${x * 12}px,${y * 12}px)`;
  };

  const top = vm?.repos?.slice().sort((a, b) => b.stars - a.stars)[0];

  return (
    <div className="panel" ref={box} onPointerMove={onMove} aria-hidden="true">
      <span className="tag">{vm ? `@${vm.login}` : "repos · terrain view"}</span>
      <svg viewBox="0 0 400 408" preserveAspectRatio="xMidYMid slice">
        <g className="l2" ref={l2}>
          {c.l2.map((d, i) => (
            <path key={i} d={d} pathLength={1} className="contour" style={{ ["--k" as string]: i }} />
          ))}
        </g>
        <g className="l1" ref={l1}>
          {c.l1.map((d, i) => (
            <path key={i} d={d} pathLength={1} className="contour" style={{ ["--k" as string]: i }} />
          ))}
        </g>
      </svg>
      <div className="mini">
        <small>Profile strength</small>
        <div className="big">
          {vm?.strength ? vm.strength.total : "--"}
          <span className="mono" style={{ fontSize: 13, color: "#6a4a3a" }}>
            {" "}
            / {vm?.strength?.max ?? 100}
          </span>
        </div>
        {top ? (
          <div className="row">
            <span>{top.name}</span>
            <span className="mono">{top.stars} stars</span>
          </div>
        ) : (
          <div className="row">
            <span>Every number cites a repo</span>
          </div>
        )}
        {!vm && (
          <div className="row">
            <span>Run an analysis to fill this in</span>
          </div>
        )}
      </div>
    </div>
  );
}
