import { CopyButton } from "./CopyButton";
import type { VmBullet } from "@/lib/viewModel";

interface Props {
  bullets: VmBullet[];
  mode: "llm" | "template";
  model?: string;
  leftOut?: string[];
  toppedUp?: boolean;
}

export function EvidenceBullets({ bullets, mode, model, leftOut, toppedUp }: Props) {
  const known = bullets.filter((b) => b.source);
  const llmCount = known.filter((b) => b.source === "llm").length;
  const tplCount = known.length - llmCount;
  const split = toppedUp && known.length === bullets.length && llmCount > 0 && tplCount > 0;
  return (
    <article className="card c12" style={{ ["--i" as string]: 6 }} aria-labelledby="s5">
      <h3 id="s5">
        Resume bullets
        <small>{bullets.some((b) => b.cites.length) ? "each cites its source" : "template output"}</small>
      </h3>
      {bullets.map((b, i) => (
        <div className="bl" key={i}>
          <div>
            <p>{b.text}</p>
            {split && b.source === "template" && (
              <p className="src">Template line, not written by the model.</p>
            )}
            {b.cites.length > 0 ? (
              <p className="ev">
                Evidence:{" "}
                {b.cites.map((c, j) => (
                  <span key={j}>
                    {j > 0 && " · "}
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noopener noreferrer">
                        {c.label}
                      </a>
                    ) : (
                      c.label
                    )}
                  </span>
                ))}
              </p>
            ) : (
              <p className="ev">No cited evidence for this line.</p>
            )}
          </div>
          <CopyButton text={b.text} label={`Copy bullet ${i + 1}`} />
        </div>
      ))}
      {leftOut && leftOut.length > 0 && (
        <div className="nope">
          <b>Left out:</b> {leftOut.join(", ")}. No repos or commits support them.
        </div>
      )}
      <p className="mode">
        {split ? (
          <>
            {llmCount} of {bullets.length} lines written by <b>{model ?? "the model"}</b>, {tplCount} from
            templates. Every line is checked against the facts above.
          </>
        ) : mode === "llm" ? (
          <>
            Written by <b>{model ?? "an LLM"}</b> from the facts above.
          </>
        ) : (
          <>Generated from templates, not an AI model.</>
        )}
      </p>
    </article>
  );
}
