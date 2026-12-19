"use client";

import { signIn, signOut, useSession } from "next-auth/react";
import { ThemeToggle } from "./ThemeToggle";

export function TopBar() {
  const { data: session, status } = useSession();
  return (
    <header className="top noprint">
      <div className="wrap">
        <a className="brand" href="/">
          <i aria-hidden="true" />
          DevLens
        </a>
        <nav aria-label="Primary">
          <a href="/#how">How it scores</a>
          <a href="/compare">Compare</a>
          {status === "authenticated" && <a href="/account">Account</a>}
          <ThemeToggle />
          {status === "authenticated" ? (
            <button className="btn" type="button" onClick={() => signOut()}>
              Sign out{session?.user?.name ? ` (${session.user.name})` : ""}
            </button>
          ) : (
            <button
              className="btn solid"
              type="button"
              disabled={status === "loading"}
              onClick={() => signIn("github")}
            >
              Sign in with GitHub
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
