import { ImageResponse } from "next/og";

export const alt = "DevLens: your repos, read honestly";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// Rendered on request: prerendering @vercel/og fails at build time on Windows paths.
export const dynamic = "force-dynamic";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#2B1710",
        color: "#DCE6EA",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 80,
        fontFamily: "monospace",
      }}
    >
      <div style={{ fontSize: 28, color: "#19D3C5", display: "flex" }}>~/devlens $ review --profile</div>
      <div style={{ fontSize: 88, fontWeight: 700, marginTop: 28, lineHeight: 1.05, display: "flex" }}>
        Your repos, read <span style={{ color: "#19D3C5", marginLeft: 20 }}>honestly_</span>
      </div>
      <div style={{ fontSize: 30, marginTop: 36, opacity: 0.85, display: "flex" }}>
        Every claim tied to the repo it came from.
      </div>
    </div>,
    size,
  );
}
