import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sign-in error - DevLens", robots: { index: false } };

const MESSAGES: Record<string, string> = {
  AccessDenied: "Access was denied. You may have cancelled the GitHub authorization.",
  Configuration: "Sign-in is temporarily unavailable. Please try again later.",
  Verification: "The sign-in link is no longer valid.",
};

export default function AuthErrorPage({ searchParams }: { searchParams: { error?: string } }) {
  const message =
    (searchParams.error && MESSAGES[searchParams.error]) ||
    "Something went wrong while signing in. Please try again.";
  return (
    <main id="main" className="mx-auto max-w-md p-6">
      <h1>Sign-in error</h1>
      <p role="alert">{message}</p>
      <Link href="/auth/signin">Try again</Link>
    </main>
  );
}
