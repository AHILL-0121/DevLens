import { ImageResponse } from "next/og";
import { runAnalysis } from "@/lib/analysisService";
import { usernameSchema } from "@/lib/validation";

export const alt = "DevLens profile strength";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: { username: string } }) {
  const name = usernameSchema.safeParse(params.username);
  let login = name.success ? name.data : "unknown";
  let score: number | null = null;
  let label = "";
  if (name.success) {
    try {
      const b = await runAnalysis(name.data);
      login = b.data.user.login;
      score = b.full.strength.total;
      label = b.full.strength.label;
    } catch {
      /* fall through to the generic card */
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
      <div style={{ fontSize: 28, color: "#19D3C5", display: "flex" }}>~/devlens $ review --profile</div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 76, fontWeight: 700, display: "flex" }}>@{login}</div>
          <div style={{ fontSize: 30, marginTop: 14, opacity: 0.85, display: "flex" }}>
            {score !== null ? label : "Your repos, read honestly."}
          </div>
        </div>
        {score !== null && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ fontSize: 190, fontWeight: 700, color: "#19D3C5", lineHeight: 1, display: "flex" }}>
              {score}
            </div>
            <div style={{ fontSize: 28, opacity: 0.85, display: "flex" }}>profile strength / 100</div>
          </div>
        )}
      </div>
    </div>,
    size,
  );
}
