import { timeAgo } from "@/lib/clientFormat";
import type { VmRepo } from "@/lib/viewModel";

export function RepoTable({ repos }: { repos: VmRepo[] }) {
  const showHygiene = repos.some((r) => r.hygiene);
  const showPush = repos.some((r) => r.pushedAt);
  const showFix = repos.some((r) => r.fixFirst);
  return (
    <article className="card c12" style={{ ["--i" as string]: 5 }} aria-labelledby="s4">
      <h3 id="s4">
        Repositories worth showing<small>ranked by signal, not just stars</small>
      </h3>
      <div className="tw">
        <table>
          <caption className="sr">Top repositories</caption>
          <thead>
            <tr>
              <th scope="col">Repo</th>
              <th scope="col">Stars</th>
              {showPush && <th scope="col">Last push</th>}
              {showHygiene && <th scope="col">Hygiene</th>}
              {showFix && <th scope="col">Fix first</th>}
            </tr>
          </thead>
          <tbody>
            {repos.map((r) => (
              <tr key={r.name}>
                <td>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      {r.name}
                    </a>
                  ) : (
                    <b>{r.name}</b>
                  )}
                  <span className="sub">{r.description || "No description"}</span>
                </td>
                <td className="mono">{r.stars}</td>
                {showPush && <td className="mono">{timeAgo(r.pushedAt)}</td>}
                {showHygiene && (
                  <td>
                    <div className="checks">
                      {(r.hygiene ?? []).map((h) => (
                        <span key={h.label} className={`tg${h.ok ? "" : " no"}`}>
                          <span className="sr">{h.ok ? "has " : "missing "}</span>
                          {h.label}
                        </span>
                      ))}
                    </div>
                  </td>
                )}
                {showFix && <td>{r.fixFirst ?? ""}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
