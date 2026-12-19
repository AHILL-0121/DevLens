import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { runAnalysis } from "@/lib/analysisService";
import { GitHubError } from "@/lib/github";
import { usernameSchema } from "@/lib/validation";
import { LiveReport } from "@/components/LiveReport";

// The analysis itself is cached for an hour in-process by runAnalysis; the page is rendered per request so a
// GitHub rate-limit error is never frozen into a cached page.
export const dynamic = "force-dynamic";

type Props = { params: { username: string } };

async function load(raw: string) {
  const name = usernameSchema.safeParse(raw);
  if (!name.success) return { kind: "invalid" as const };
  try {
    const b = await runAnalysis(name.data);
    return {
      kind: "ok" as const,
      login: b.data.user.login,
      total: b.full.strength.total,
      label: b.full.strength.label,
    };
  } catch (e) {
    if (e instanceof GitHubError && e.code === "not_found") return { kind: "missing" as const };
    return { kind: "unavailable" as const, login: name.data };
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load(params.username);
  if (r.kind === "ok") {
    const title = `@${r.login}: profile strength ${r.total}/100`;
    const description = `${r.label}. A DevLens read of @${r.login}'s public GitHub repositories, with every claim tied to a repo.`;
    return {
      title,
      description,
      openGraph: { title, description, type: "profile" },
      twitter: { card: "summary_large_image", title, description },
    };
  }
  return { title: `@${params.username.slice(0, 39)}`, robots: { index: false } };
}

export default async function UserPage({ params }: Props) {
  const r = await load(params.username);
  if (r.kind === "invalid" || r.kind === "missing") notFound();
  const login = r.login;
  return (
    <main id="main">
      <div className="wrap pagehead">
        <p className="eyebrow">
          ~/devlens <span style={{ color: "var(--accent-text)" }}>$</span> review --profile {login}
        </p>
        {r.kind === "ok" && (
          <p className="server-sum mono">
            @{r.login} · profile strength {r.total}/100 · {r.label}
          </p>
        )}
      </div>
      <LiveReport username={login} />
    </main>
  );
}
