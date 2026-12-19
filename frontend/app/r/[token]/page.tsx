import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { shareTokenSchema } from "@/lib/validation";
import { getPublicReportByToken } from "@/lib/reports";
import { toViewModel } from "@/lib/viewModel";
import { ReportView } from "@/components/ReportView";

export const dynamic = "force-dynamic";

type Props = { params: { token: string } };

async function load(token: string) {
  if (!shareTokenSchema.safeParse(token).success) return null;
  try {
    return await getPublicReportByToken(token);
  } catch {
    return null; // database unavailable: same friendly page as a missing report
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const report = await load(params.token);
  const robots = { index: false, follow: false };
  if (!report) return { title: "Report not found", robots };
  const title = `@${report.githubUsername}: profile strength ${report.atsScore}/100`;
  return {
    title,
    robots,
    openGraph: { title, type: "article" },
    twitter: { card: "summary_large_image", title },
  };
}

export default async function SharedReportPage({ params }: Props) {
  const report = await load(params.token);
  if (!report) notFound();
  const vm = toViewModel(report.reportData);
  const date = report.createdAt.toISOString().slice(0, 10);
  return (
    <main id="main">
      <div className="wrap pagehead">
        <p className="banner" role="note">
          Saved snapshot from <b>{date}</b>, rubric {report.rubricVersion}. Numbers here do not update. Shared
          by its owner; not indexed by search engines.
        </p>
      </div>
      <section className="wrap report" aria-label={`Saved report for ${report.githubUsername}`}>
        <ReportView vm={vm} saved asH1 />
      </section>
    </main>
  );
}
