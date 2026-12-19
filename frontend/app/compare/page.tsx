import type { Metadata } from "next";
import { CompareView } from "@/components/CompareView";

export const metadata: Metadata = {
  title: "Compare two profiles",
  description:
    "Put two public GitHub profiles side by side: strength components and skills, shared and unique.",
};

export default function ComparePage({ searchParams }: { searchParams: { a?: string; b?: string } }) {
  const ok = (v?: string) => (v && /^[A-Za-z0-9-]{1,39}$/.test(v) ? v : "");
  return (
    <main id="main" className="wrap prose wide">
      <p className="eyebrow">~/devlens $ diff --profiles</p>
      <h1>Compare two profiles</h1>
      <p className="lede">
        Both are scored with the same rules from public data. Useful for seeing where two profiles differ, not
        for deciding who is better.
      </p>
      <CompareView initialA={ok(searchParams.a)} initialB={ok(searchParams.b)} />
    </main>
  );
}
