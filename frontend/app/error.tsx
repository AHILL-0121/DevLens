"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main" className="wrap statepage">
      <p className="eyebrow">error</p>
      <h1>Something broke on our side.</h1>
      <p className="lede">
        The page failed to load. Your input was not lost on a server; try again, and if it keeps failing, come
        back later.
      </p>
      {error.digest && <p className="mono hint">Reference: {error.digest}</p>}
      <p>
        <button className="btn solid" type="button" onClick={reset}>
          Try again
        </button>{" "}
        <a className="btn" href="/">
          Go home
        </a>
      </p>
    </main>
  );
}
