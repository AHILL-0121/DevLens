import type { Metadata } from "next";
import { isOAuthConfigured } from "@/lib/auth";
import { SignInButton } from "./SignInButton";

export const metadata: Metadata = { title: "Sign in - DevLens", robots: { index: false } };
export const dynamic = "force-dynamic"; // reads env at request time

function safeCallback(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  // only same-site relative paths
  return v && v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

export default function SignInPage({ searchParams }: { searchParams: { callbackUrl?: string | string[] } }) {
  return (
    <main id="main" className="mx-auto max-w-md p-6">
      <h1>Sign in to DevLens</h1>
      <p>Sign in with GitHub to save and share your reports. Analysis itself needs no account.</p>
      {isOAuthConfigured() ? (
        <SignInButton callbackUrl={safeCallback(searchParams.callbackUrl)} />
      ) : (
        <p role="status">
          Sign-in is not configured on this deployment (no GitHub OAuth credentials). You can still analyze
          any public profile.
        </p>
      )}
    </main>
  );
}
