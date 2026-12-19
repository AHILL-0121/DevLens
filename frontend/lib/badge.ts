/** Small flat SVG badge ("DevLens | profile strength 74"). Pure string building, XSS-safe. */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

const colorFor = (n: number) =>
  n >= 80 ? "#2da44e" : n >= 60 ? "#4c9f38" : n >= 40 ? "#dfb317" : n >= 20 ? "#fe7d37" : "#e05d44";

/** score null renders a grey "unavailable" badge */
export function renderBadge(score: number | null): string {
  const left = "DevLens";
  const right =
    score === null ? "unavailable" : `profile strength ${Math.max(0, Math.min(100, Math.round(score)))}`;
  const color = score === null ? "#9f9f9f" : colorFor(score);
  const w = (t: string) => Math.round(t.length * 6.6) + 14;
  const lw = w(left);
  const rw = w(right);
  const total = lw + rw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${esc(left)}: ${esc(right)}"><title>${esc(left)}: ${esc(right)}</title><rect width="${lw}" height="20" fill="#2b1710"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14">${esc(left)}</text><text x="${lw + rw / 2}" y="14">${esc(right)}</text></g></svg>`;
}
