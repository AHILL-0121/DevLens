"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import type { ReportViewModel } from "@/lib/viewModel";
import { initials } from "@/lib/clientFormat";
import { reportToMarkdown } from "@/lib/markdownExport";
import { CopyButton } from "./CopyButton";
import { StatStrip } from "./StatStrip";
import { ScoreCard } from "./ScoreCard";
import { LanguageBar } from "./LanguageBar";
import { ContributionHeatmap } from "./ContributionHeatmap";
import { RepoTable } from "./RepoTable";
import { EvidenceBullets } from "./EvidenceBullets";
import { JobFitPanel } from "./JobFitPanel";
import { NextMoves } from "./NextMoves";
import {
  AboutRoadmap,
  BadgeSnippet,
  PinnedRepos,
  ProfileReadmeCard,
  HistoryTrend,
  RepoDoctor,
  SeniorityCard,
} from "./ReportExtras";

/** Empty shells with a shimmer, shaped like the report they stand in for. */
export function ReportSkeleton() {
  return (
    <div className="is-loading" aria-hidden="true">
      <div className="strip sk sk-shell strip-sk" />
      <div className="grid">
        <div className="card hero-card sk c7 sk-shell tall" />
        <div className="card sk c5 sk-shell tall" />
        <div className="card sk c12 sk-shell" />
        <div className="card sk c6 sk-shell" />
        <div className="card sk c6 sk-shell" />
      </div>
    </div>
  );
}

export function ReportView({
  vm,
  saved = false,
  asH1 = false,
}: {
  vm: ReportViewModel;
  /** A stored snapshot: no live job matching, history or badge. */ saved?: boolean;
  /** Use an h1 for the name (pages that have no hero). */ asH1?: boolean;
}) {
  const Name = asH1 ? "h1" : "h2";
  const [go, setGo] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [pdfNote, setPdfNote] = useState<string | null>(null);
  useEffect(() => {
    // two frames so the initial (rest) state paints first and the transitions have something to run from
    const id = window.setTimeout(() => setGo(true), 40);
    return () => window.clearTimeout(id);
  }, [vm]);

  const savePdf = async () => {
    setPdfNote(null);
    try {
      const { exportReportPdf } = await import("@/lib/pdfGenerator"); // jsPDF loads only now
      const how = await exportReportPdf(vm);
      if (how === "print")
        setPdfNote(
          "This profile has characters the PDF font cannot draw, so the print dialog opened. Choose Save as PDF there.",
        );
    } catch {
      setPdfNote("Could not create the PDF. Try Print instead (Ctrl/Cmd+P).");
    }
  };

  return (
    <div className={go ? "done" : ""}>
      <div className="ident" style={{ ["--i" as string]: 0 }}>
        <div className="avatar" aria-hidden="true">
          {vm.avatarUrl && !avatarFailed ? (
            <Image
              src={vm.avatarUrl}
              alt=""
              width={60}
              height={60}
              sizes="60px"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            initials(vm.name ?? vm.login)
          )}
        </div>
        <div>
          <Name id="rt">
            {vm.name ?? vm.login}
            <span>@{vm.login}</span>
          </Name>
          {(vm.bio || vm.location) && <p>{[vm.bio, vm.location].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className="actions noprint">
          <CopyButton text={vm.summary} label="Copy summary">
            Copy summary
          </CopyButton>
          <CopyButton text={reportToMarkdown(vm)} label="Copy as Markdown">
            Copy Markdown
          </CopyButton>
          <button className="btn" type="button" onClick={savePdf}>
            Save as PDF
          </button>
          <a className="btn turq" href={vm.profileUrl} target="_blank" rel="noopener noreferrer">
            View on GitHub
          </a>
        </div>
      </div>
      {pdfNote && (
        <p className="banner" role="status">
          {pdfNote}
        </p>
      )}

      {vm.stats && <StatStrip stats={vm.stats} go={go} />}

      <div className="grid">
        {vm.strength && <ScoreCard s={vm.strength} go={go} />}
        {vm.languages && <LanguageBar languages={vm.languages} basis={vm.languagesBasis} />}
        {vm.heatmap && <ContributionHeatmap h={vm.heatmap} />}
        {vm.seniority && <SeniorityCard s={vm.seniority} solo={!vm.repoDoctor} />}
        {vm.repoDoctor && <RepoDoctor items={vm.repoDoctor} solo={!vm.seniority} />}
        {vm.repos && <RepoTable repos={vm.repos} />}
        {vm.bullets && (
          <EvidenceBullets
            bullets={vm.bullets}
            mode={vm.insightMode}
            model={vm.model}
            leftOut={vm.leftOut}
            toppedUp={vm.toppedUp}
          />
        )}
        {vm.profileReadme && <ProfileReadmeCard r={vm.profileReadme} login={vm.login} />}
        {vm.pinnedSuggestions && <PinnedRepos items={vm.pinnedSuggestions} />}
        {(vm.about || vm.roadmap) && <AboutRoadmap about={vm.about} roadmap={vm.roadmap} />}
        {!saved && <JobFitPanel username={vm.login} />}
        {!saved && <HistoryTrend login={vm.login} />}
        {!saved && <BadgeSnippet login={vm.login} />}
      </div>

      {vm.moves && <NextMoves moves={vm.moves} strength={vm.strength} reachable={vm.reachable} go={go} />}
    </div>
  );
}
