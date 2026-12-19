import { getSiteUrl } from "@/lib/siteUrl";
export const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function validateUsername(v: string): string | null {
  const t = v.trim();
  if (!t) return "Enter a GitHub username.";
  if (!USERNAME_RE.test(t)) return "GitHub usernames use letters, numbers and single hyphens.";
  return null;
}

export function timeAgo(iso?: string, now: number = Date.now()): string {
  if (!iso) return "unknown";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "unknown";
  const d = Math.max(0, Math.floor((now - t) / 86400000));
  if (d < 1) return "today";
  if (d < 30) return `${d}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/^@/, "")
    .split(/[\s-_.]+/)
    .filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return s.toUpperCase();
}

/** True if every character is within Latin-1, which jsPDF's built-in Helvetica can render. */
export function isLatin1(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 255) return false;
  return true;
}

/** Recent searches, kept in localStorage (max 5). */
const RECENT_KEY = "dl-recent";
export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
export function pushRecent(name: string): string[] {
  const next = [name, ...readRecent().filter((x) => x.toLowerCase() !== name.toLowerCase())].slice(0, 5);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked */
  }
  return next;
}
export function clearRecent(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    /* storage blocked */
  }
}

export const SITE_URL = getSiteUrl();
