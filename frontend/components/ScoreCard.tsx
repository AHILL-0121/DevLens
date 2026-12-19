import { Odometer } from "./Odometer";
import type { VmStrength } from "@/lib/viewModel";

export function ScoreCard({ s, go }: { s: VmStrength; go: boolean }) {
  const pct = Math.max(0, Math.min(100, (s.total / (s.max || 100)) * 100));
  const title = s.legacy ? "Profile score" : "Profile strength";
  return (
    <article
      className={`card hero-card c7${go ? " sweep" : ""}`}
      style={{ ["--i" as string]: 2 }}
      aria-labelledby="s1"
    >
      <h3 id="s1">
        {title}
        <small>
          {s.rubricVersion ? `${/^\d/.test(s.rubricVersion) ? "rubric v" : ""}${s.rubricVersion} · ` : ""}
          {s.max} pts
        </small>
      </h3>
      <div className="score">
        <div
          className="ring"
          role="img"
          aria-label={`${title} ${s.total} out of ${s.max}`}
          style={{ ["--p" as string]: pct }}
        >
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="bg" cx="60" cy="60" r="52" />
            <circle className="fg" cx="60" cy="60" r="52" />
          </svg>
          <div className="num">
            <b>
              <Odometer value={s.total} go={go} />
            </b>
            <span>of {s.max}</span>
          </div>
        </div>
        <div className="rubric">
          {s.components.map((c, i) => (
            <div key={c.name} title={c.explanation}>
              <span>{c.name}</span>
              <span className="trk">
                <i
                  style={{
                    ["--w" as string]: `${c.max ? (c.points / c.max) * 100 : 0}%`,
                    ["--k" as string]: i,
                  }}
                />
              </span>
              <span className="n">
                {c.points}/{c.max}
              </span>
            </div>
          ))}
        </div>
      </div>
      {s.components.some((c) => c.explanation) && (
        <details className="why">
          <summary>How each part was scored</summary>
          <ul>
            {s.components
              .filter((c) => c.explanation)
              .map((c) => (
                <li key={c.name}>
                  <b>{c.name}:</b> {c.explanation}
                </li>
              ))}
          </ul>
        </details>
      )}
      <p className="note">
        {s.note ?? (
          <>
            This is not an &ldquo;ATS score&rdquo;. Applicant tracking systems read resumes, not GitHub. It
            measures how legible your work is to a human reviewer.{" "}
          </>
        )}
        <a href="/#how">Read the rules.</a>
      </p>
    </article>
  );
}
