import { ImageResponse } from "next/og";
import { shareTokenSchema } from "@/lib/validation";
import { getPublicReportByToken } from "@/lib/reports";

export const alt = "Saved DevLens report";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: { token: string } }) {
  let login = "";
  let score: number | null = null;
  if (shareTokenSchema.safeParse(params.token).success) {
    try {
      const r = await getPublicReportByToken(params.token);
      if (r) {
        login = r.githubUsername;
        score = r.atsScore;
      }
    } catch {
      /* generic card */
    }
  }
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#2B1710",
        color: "#DCE6EA",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        fontFamily: "monospace",
      }}
    >
      <div style={{ fontSize: 28, color: "#19D3C5", display: "flex" }}>~/devlens $ saved report</div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
        <div style={{ fontSize: 72, fontWeight: 700, display: "flex" }}>
          {login ? `@${login}` : "Report not found"}
        </div>
        {score !== null && (
          <div style={{ fontSize: 180, fontWeight: 700, color: "#19D3C5", lineHeight: 1, display: "flex" }}>
            {score}
          </div>
        )}
      </div>
    </div>,
    size,
  );
}
