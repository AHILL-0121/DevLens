"use client";

import { useEffect, useRef, useState } from "react";
import { motionOn } from "./motion";

function burst(el: HTMLElement) {
  if (!motionOn()) return;
  const b = el.getBoundingClientRect();
  for (let i = 0; i < 8; i++) {
    const s = document.createElement("i"),
      a = (i / 8) * Math.PI * 2;
    Object.assign(s.style, {
      position: "fixed",
      left: `${b.left + b.width / 2}px`,
      top: `${b.top + b.height / 2}px`,
      width: "6px",
      height: "6px",
      borderRadius: "50%",
      background: "#19D3C5",
      pointerEvents: "none",
      zIndex: "50",
    });
    document.body.appendChild(s);
    s.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * 34}px,${Math.sin(a) * 34}px) scale(.2)`, opacity: 0 },
      ],
      { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" },
    ).onfinish = () => s.remove();
  }
}

export function CopyButton({
  text,
  label,
  children = "Copy",
}: {
  text: string;
  label: string;
  children?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [flip, setFlip] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const click = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* clipboard blocked: still show state so the user is not left guessing */
    }
    if (btn.current) burst(btn.current);
    // flip: rotate out, swap label, rotate in
    setFlip(true);
    timers.current.push(
      window.setTimeout(
        () => {
          setCopied(true);
          setFlip(false);
        },
        motionOn() ? 90 : 0,
      ),
    );
    timers.current.push(
      window.setTimeout(() => {
        setFlip(true);
      }, 1600),
    );
    timers.current.push(
      window.setTimeout(
        () => {
          setCopied(false);
          setFlip(false);
        },
        1600 + (motionOn() ? 90 : 0),
      ),
    );
  };

  return (
    <button
      ref={btn}
      className="btn copy-btn"
      type="button"
      onClick={click}
      aria-label={
        copied ? undefined : label.toLowerCase().includes(String(children).toLowerCase()) ? label : undefined
      }
      title={label}
    >
      <span className="face" style={{ transform: flip && motionOn() ? "rotateX(90deg)" : "none" }}>
        {copied ? "Copied" : children}
      </span>
    </button>
  );
}
