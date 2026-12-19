export default function NotFound() {
  return (
    <main id="main" className="wrap statepage">
      <p className="eyebrow">error 404</p>
      <h1>Nothing here.</h1>
      <p className="lede">
        This page does not exist, a GitHub user with that name was not found, or a shared report was made
        private or deleted.
      </p>
      <p>
        <a className="btn solid" href="/">
          Analyze a username
        </a>
      </p>
    </main>
  );
}
