import type { Metadata } from "next";
import { PRIVACY_POLICY as P } from "@/lib/privacy";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <main id="main" className="wrap prose">
      <p className="eyebrow">legal, in plain words</p>
      <h1>Privacy</h1>
      <p className="lede">
        What DevLens stores, who receives data, how long it is kept, and how to delete it. Last updated{" "}
        {P.updated}.
      </p>

      <h2>What we collect</h2>
      <ul>
        {P.collected.map((c) => (
          <li key={c.item}>
            <b>{c.item}.</b> <span>Used for: {c.purpose}.</span>
          </li>
        ))}
      </ul>

      <h2>What we do not collect</h2>
      <ul>
        {P.notCollected.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>

      <h2>Who receives data</h2>
      <div className="tw">
        <table>
          <caption className="sr">Third parties</caption>
          <thead>
            <tr>
              <th scope="col">Service</th>
              <th scope="col">Receives</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {P.thirdParties.map((t) => (
              <tr key={t.name}>
                <td>
                  <b>{t.name}</b>
                </td>
                <td>{t.receives}</td>
                <td>{t.purpose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>How long it is kept</h2>
      <ul>
        {P.retention.map((r) => (
          <li key={r.item}>
            <b>{r.item}:</b> {r.period}
          </li>
        ))}
      </ul>

      <h2>Deleting your data</h2>
      <p>
        {P.deletion.description} You can do this from <a href="/account">your account page</a>.
      </p>
    </main>
  );
}
