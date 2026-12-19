"use client";

import { useEffect, useState } from "react";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Rolling-digit number. Digits start at 0 and roll to the value once `go` is true. */
export function Odometer({ value, go }: { value: number; go: boolean }) {
  const [rolled, setRolled] = useState(false);
  useEffect(() => {
    if (!go) {
      setRolled(false);
      return;
    }
    const id = window.setTimeout(() => setRolled(true), 50); // after the rest state has painted
    return () => window.clearTimeout(id);
  }, [go, value]);

  const str = Math.round(value).toLocaleString("en-US");
  let di = 0;
  return (
    <>
      <span className="sr">{str}</span>
      <span className="odo" aria-hidden="true">
        {[...str].map((ch, i) =>
          /\d/.test(ch) ? (
            <span className="od" aria-hidden="true" key={i}>
              <span
                className="col"
                style={{ ["--n" as string]: rolled ? ch : 0, ["--dl" as string]: `${di++ * 70}ms` }}
              >
                {DIGITS.map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
            </span>
          ) : (
            <span className="s" aria-hidden="true" key={i}>
              {ch}
            </span>
          ),
        )}
      </span>
    </>
  );
}
