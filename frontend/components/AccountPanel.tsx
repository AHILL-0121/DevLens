"use client";

import { useCallback, useEffect, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { CopyButton } from "./CopyButton";
import { SITE_URL } from "@/lib/clientFormat";

interface Rep {
  id: string;
  githubUsername: string;
  atsScore: number;
  atsGrade: string;
  isPublic: boolean;
  shareToken: string | null;
  note?: string | null;
  createdAt: string;
}
interface Me {
  githubUsername?: string | null;
  name?: string | null;
  reportCount?: number;
  customRoleCount?: number;
}

export function AccountPanel() {
  const { status } = useSession();
  const [reports, setReports] = useState<Rep[] | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      const [r, m] = await Promise.all([fetch("/api/reports"), fetch("/api/me")]);
      if (r.ok) setReports(await r.json());
      else
        setLoadErr(
          r.status === 404 || r.status >= 500
            ? "Saved reports are unavailable right now."
            : "Could not load saved reports.",
        );
      if (m.ok) setMe(await m.json());
    } catch {
      setLoadErr("Could not reach the server.");
    }
  }, []);
  useEffect(() => {
    if (status === "authenticated") void load();
  }, [status, load]);

  const toggle = async (r: Rep) => {
    setMsg(null);
    const res = await fetch(`/api/reports/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublic: !r.isPublic }),
    }).catch(() => null);
    if (res?.ok) {
      const u = await res.json();
      setReports(
        (l) =>
          l && l.map((x) => (x.id === r.id ? { ...x, isPublic: u.isPublic, shareToken: u.shareToken } : x)),
      );
    } else setMsg("Could not change visibility.");
  };
  const del = async (r: Rep) => {
    if (!window.confirm(`Delete the saved report for @${r.githubUsername}? This cannot be undone.`)) return;
    setMsg(null);
    const res = await fetch(`/api/reports/${r.id}`, { method: "DELETE" }).catch(() => null);
    if (res && (res.ok || res.status === 204)) setReports((l) => l && l.filter((x) => x.id !== r.id));
    else setMsg("Could not delete that report.");
  };
  const deleteAccount = async () => {
    setDeleting(true);
    setMsg(null);
    const res = await fetch("/api/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    }).catch(() => null);
    if (res && (res.ok || res.status === 204)) await signOut({ callbackUrl: "/" });
    else {
      setMsg("Could not delete the account. Nothing was changed.");
      setDeleting(false);
    }
  };

  if (status === "loading")
    return (
      <p className="hint" role="status">
        Checking sign-in...
      </p>
    );
  if (status !== "authenticated") {
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <h2 className="plain-h">You are signed out</h2>
        <p className="lede">
          Sign in with GitHub to keep saved reports, custom job roles and score history. You do not need an
          account to analyze a profile.
        </p>
        <p style={{ marginTop: 16 }}>
          <button className="btn solid" type="button" onClick={() => signIn("github")}>
            Sign in with GitHub
          </button>
        </p>
      </div>
    );
  }

  return (
    <>
      {me && (
        <p className="lede">
          Signed in as @{me.githubUsername ?? me.name ?? "unknown"}. {me.reportCount ?? 0} saved reports,{" "}
          {me.customRoleCount ?? 0} saved roles.
        </p>
      )}
      <div aria-live="polite">
        {msg && (
          <p className="unavail" role="alert">
            {msg}
          </p>
        )}
      </div>

      <section aria-labelledby="sr-h" className="acct-sec">
        <h2 id="sr-h" className="plain-h">
          Saved reports
        </h2>
        {loadErr && <p className="unavail">{loadErr}</p>}
        {reports && reports.length === 0 && <p className="empty">No saved reports yet.</p>}
        {reports && reports.length > 0 && (
          <ul className="replist">
            {reports.map((r) => {
              const url = r.shareToken ? `${SITE_URL}/r/${r.shareToken}` : null;
              return (
                <li key={r.id} className="card">
                  <div>
                    <b>@{r.githubUsername}</b>{" "}
                    <span className="mono">
                      {r.atsScore}/100 · {r.atsGrade}
                    </span>
                    <div className="mono hint">
                      {r.createdAt.slice(0, 10)}
                      {r.note ? ` · ${r.note}` : ""} · {r.isPublic ? "public link on" : "private"}
                    </div>
                  </div>
                  <div className="actions">
                    {r.isPublic && url && (
                      <>
                        <a className="btn" href={`/r/${r.shareToken}`}>
                          Open
                        </a>
                        <CopyButton text={url} label={`Copy share link for ${r.githubUsername}`}>
                          Copy link
                        </CopyButton>
                      </>
                    )}
                    <button className="btn" type="button" onClick={() => toggle(r)}>
                      {r.isPublic ? "Make private" : "Make public"}
                    </button>
                    <button className="btn danger" type="button" onClick={() => del(r)}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="da-h" className="acct-sec">
        <h2 id="da-h" className="plain-h">
          Delete account
        </h2>
        <p>
          This removes your account, sessions, saved reports, saved roles and score history. It cannot be
          undone. See <a href="/privacy">what is stored</a>.
        </p>
        <label htmlFor="confirm-del" className="hint">
          Type DELETE to enable the button
        </label>
        <div className="fitbar">
          <input
            id="confirm-del"
            className="textin"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            className="btn danger"
            type="button"
            disabled={confirm !== "DELETE" || deleting}
            onClick={deleteAccount}
          >
            {deleting ? "Deleting..." : "Delete my account"}
          </button>
        </div>
      </section>
    </>
  );
}
