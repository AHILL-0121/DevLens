/** @type {import('tailwindcss').Config} */
// Tokens live as CSS variables in app/globals.css (light + [data-theme="dark"]).
// This maps them into Tailwind so utilities and the design system cannot drift apart.
module.exports = {
  content: ["./components/**/*.{js,ts,jsx,tsx,mdx}", "./app/**/*.{js,ts,jsx,tsx,mdx}"],
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)",
        surface: "var(--surface)",
        ink: { DEFAULT: "var(--ink)", 2: "var(--ink-2)", 3: "var(--ink-3)" },
        line: { DEFAULT: "var(--line)", strong: "var(--line-strong)" },
        accent: { DEFAULT: "var(--turq)", text: "var(--accent-text)", soft: "var(--accent-soft)" },
        cocoa: "#2B1710",
        fog: "#DCE6EA",
        turq: "#19D3C5",
      },
      fontFamily: {
        display: ["var(--font-martian)", "ui-monospace", "monospace"],
        mono: ["var(--font-jb)", "ui-monospace", "monospace"],
      },
      borderRadius: { DEFAULT: "10px" },
    },
  },
  plugins: [],
};
