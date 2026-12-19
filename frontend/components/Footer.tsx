export function Footer() {
  return (
    <footer>
      <div className="wrap">
        <span>DevLens · reads public GitHub data only</span>
        <span className="mono">
          <a href="/privacy">privacy</a>
          {" · "}
          <a href="https://github.com/AHILL-0121" target="_blank" rel="noopener noreferrer">
            source on GitHub
          </a>
        </span>
      </div>
    </footer>
  );
}
