export default function Loading() {
  return (
    <main id="main" className="wrap statepage" aria-busy="true">
      <p className="eyebrow" role="status">
        loading...
      </p>
      <div className="card sk sk-shell is-loading" aria-hidden="true" />
    </main>
  );
}
