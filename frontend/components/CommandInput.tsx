"use client";

import { useEffect, useRef, useState } from "react";
import { clearRecent, readRecent, validateUsername } from "@/lib/clientFormat";

interface Props {
  busy: boolean;
  apiError: string | null;
  onSubmit: (username: string) => void;
  initialValue?: string;
}

export function CommandInput({ busy, apiError, onSubmit, initialValue = "" }: Props) {
  const [value, setValue] = useState(initialValue);
  const [recent, setRecent] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // re-read after each run (busy flips) so a just-analyzed name appears
  useEffect(() => setRecent(readRecent()), [busy]);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Cmd/Ctrl+K focuses the field from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        setRecent(readRecent());
        setOpen(true);
      }
    };
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateUsername(value);
    if (problem) {
      setError(problem);
      setShake(false);
      requestAnimationFrame(() => setShake(true)); // restart the impact shake
      input.current?.focus();
      return;
    }
    setError(null);
    setOpen(false);
    onSubmit(value.trim());
  };
  const pick = (name: string) => {
    setValue(name);
    setError(null);
    setOpen(false);
    onSubmit(name);
  };
  const clear = () => {
    clearRecent();
    setRecent([]);
    setOpen(false);
    input.current?.focus();
  };

  const shown = error ?? apiError ?? "";

  return (
    <div
      ref={box}
      className="cmd"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <form
        className={`search${shake ? " shake" : ""}`}
        role="search"
        noValidate
        onSubmit={submit}
        onAnimationEnd={() => setShake(false)}
      >
        <label className="sr" htmlFor="u">
          GitHub username
        </label>
        <span className="pre" aria-hidden="true">
          <b style={{ color: "var(--accent-text)", marginRight: 8 }}>$</b>github.com/
        </span>
        <input
          id="u"
          ref={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="octocat"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={39}
          aria-describedby="err"
          aria-invalid={error ? true : undefined}
        />
        <button type="submit">{busy ? "Reading…" : "Analyze"}</button>
      </form>
      {open && recent.length > 0 && (
        <div className="recent-pop" id="recent-list" role="group" aria-label="Recent searches">
          <span className="rh">Recent searches</span>
          {recent.map((r) => (
            <button key={r} type="button" className="ritem" onClick={() => pick(r)}>
              <span aria-hidden="true">&gt; </span>
              {r}
            </button>
          ))}
          <button type="button" className="rclear" onClick={clear}>
            Clear recent searches
          </button>
        </div>
      )}
      <p className="err" id="err" role="alert">
        {shown}
      </p>
      <p className="hint">
        Public data only · no sign-in to analyze · press <span className="mono">Ctrl/⌘ K</span> to focus
      </p>
      {recent.length > 0 && (
        <p className="recent-row">
          <span>Recent:</span>
          {recent.map((r) => (
            <button key={r} type="button" onClick={() => pick(r)} disabled={busy}>
              {r}
            </button>
          ))}
          <button type="button" className="rclear" onClick={clear}>
            clear
          </button>
        </p>
      )}
    </div>
  );
}
