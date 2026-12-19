"use client";

/** True unless the user asked for reduced motion. Evaluated at call time, never cached. */
export function motionOn(): boolean {
  if (typeof window === "undefined") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, motionOn() ? ms : 0));
