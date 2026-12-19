import { getSiteUrl } from "@/lib/siteUrl";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SessionProvider } from "./providers";
import { TopBar } from "@/components/TopBar";
import { Footer } from "@/components/Footer";

// Self-hosted (OFL) variable fonts: no build-time or runtime request to Google.
const martian = localFont({
  src: "./fonts/martian-mono-latin.woff2",
  weight: "400 600",
  variable: "--font-martian",
  display: "swap",
});
const jb = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "400 600",
  variable: "--font-jb",
  display: "swap",
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "DevLens: your repos, read honestly", template: "%s | DevLens" },
  description:
    "Paste a GitHub username. DevLens reads public repositories, scores what it can measure, and ties every claim to the repo it came from.",
  openGraph: { title: "DevLens: your repos, read honestly", siteName: "DevLens", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF3F5" },
    { media: "(prefers-color-scheme: dark)", color: "#20110B" },
  ],
};

// Runs before first paint: restores the saved theme and flags motion preference. No flash.
const themeScript = `try{var t=localStorage.getItem('dl-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}
if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('motion');`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="light"
      className={`${martian.variable} ${jb.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <SessionProvider>
          <TopBar />
          {children}
          <Footer />
        </SessionProvider>
      </body>
    </html>
  );
}
