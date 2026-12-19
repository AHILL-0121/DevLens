import type { Metadata } from "next";
import { AccountPanel } from "@/components/AccountPanel";

export const metadata: Metadata = { title: "Account", robots: { index: false } };

export default function AccountPage() {
  return (
    <main id="main" className="wrap prose">
      <p className="eyebrow">account</p>
      <h1>Your account</h1>
      <AccountPanel />
    </main>
  );
}
