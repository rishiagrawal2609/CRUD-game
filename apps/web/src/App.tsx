import copy from './i18n/en.json';
import Playground from './Playground';
import ChallengeFlow from './ChallengeFlow';

function Mark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <a className={`brand${footer ? ' footer-brand' : ''}`} href="/" aria-label={copy.nav.home}>
      <Mark />
      <span>{copy.nav.brand}</span>
    </a>
  );
}

function App() {
  if (window.location.pathname === '/playground') return <Playground />;
  if (window.location.pathname === '/learn') return <ChallengeFlow />;

  return (
    <main>
      <header className="topbar">
        <Brand />
        <nav aria-label={copy.nav.mainNavigation}>
          <a href="#levels">{copy.nav.levels}</a>
          <a href="#how-it-works">{copy.nav.howItWorks}</a>
          <a href="/playground">{copy.nav.playground}</a>
        </nav>
        <div className="save-note">
          <span className="save-dot" /> {copy.nav.noAccount}
        </div>
      </header>

      <section className="hero page-width" id="home" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-rule" />
            {copy.hero.eyebrow}
          </p>
          <h1 id="hero-title">
            {copy.hero.titleFirst}
            <br />
            {copy.hero.titleSecond}
          </h1>
          <p className="hero-description">
            {copy.hero.descriptionBefore} <code>mongosh</code> {copy.hero.descriptionAfter}
          </p>
          <div className="hero-actions">
            <a className="button button-primary" href="/learn?track=beginner">
              {copy.hero.start} <span aria-hidden="true">↘</span>
            </a>
            <a className="text-link" href="#levels">
              {copy.hero.allLevels}
            </a>
          </div>
          <p className="hero-footnote">
            <span aria-hidden="true">⌁</span> {copy.hero.progress}
          </p>
        </div>

        <div className="query-card" role="group" aria-label={copy.hero.queryPreviewLabel}>
          <div className="query-topline">
            <div className="window-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <span>{copy.hero.room}</span>
            <span className="readonly-tag">
              <span /> {copy.hero.readOnly}
            </span>
          </div>
          <div className="query-body">
            <p className="query-comment">{copy.hero.queryComment}</p>
            <p className="query-line">
              <span className="prompt">library&gt;</span> db.books.find(
            </p>
            <p className="query-line query-indent">
              &#123; author: <span className="query-string">&quot;{copy.hero.author}&quot;</span>{' '}
              &#125;
            </p>
            <p className="query-line">)</p>
            <div className="query-divider" />
            <div className="book-result">
              <span className="book-index">01</span>
              <div>
                <strong>{copy.hero.title}</strong>
                <span>
                  {copy.hero.bookMeta} <b>·</b> {copy.hero.year}
                </span>
              </div>
              <span className="result-check" aria-hidden="true">
                ✓
              </span>
            </div>
          </div>
          <div className="query-footer">
            <span>
              <i className="status-dot" /> {copy.hero.resultCount}
            </span>
            <span>{copy.hero.firstQuery}</span>
          </div>
        </div>
        <div className="hero-stamp" aria-hidden="true">
          <span>{copy.hero.stampTop}</span>
          <strong>{copy.hero.stampCenter}</strong>
          <span>{copy.hero.stampBottom}</span>
        </div>
      </section>

      <section className="start-section" id="start" aria-labelledby="start-title">
        <div className="page-width start-inner">
          <div className="section-heading">
            <div>
              <p className="eyebrow">
                <span className="eyebrow-rule" />
                {copy.start.eyebrow}
              </p>
              <h2 id="start-title">
                {copy.start.titleFirst}
                <br />
                {copy.start.titleSecond}
              </h2>
            </div>
            <p className="section-aside">{copy.start.aside}</p>
          </div>
          <div className="start-options">
            <a
              className="start-option beginner-option start-option-link"
              href="/learn?track=beginner"
            >
              <span className="option-symbol seed-symbol" aria-hidden="true">
                ✳
              </span>
              <span className="option-copy">
                <strong>{copy.start.beginnerTitle}</strong>
                <span>{copy.start.beginnerDescription}</span>
              </span>
            </a>
            <a className="start-option sql-option start-option-link" href="/learn?track=sql">
              <span className="option-symbol turn-symbol" aria-hidden="true">
                ⇄
              </span>
              <span className="option-copy">
                <strong>{copy.start.sqlTitle}</strong>
                <span>{copy.start.sqlDescription}</span>
              </span>
            </a>
            <article className="workshop-option">
              <span className="workshop-icon" aria-hidden="true">
                20
              </span>
              <span>
                <strong>{copy.start.workshopTitle}</strong>
                <span>{copy.start.workshopDescription}</span>
              </span>
            </article>
          </div>
        </div>
      </section>

      <section className="levels-section page-width" id="levels" aria-labelledby="levels-title">
        <div className="levels-header">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy.levels.eyebrow}
            </p>
            <h2 id="levels-title">
              {copy.levels.titleFirst}
              <br />
              {copy.levels.titleSecond}
            </h2>
          </div>
          <p>{copy.levels.description}</p>
        </div>
        <div className="level-list" role="list" aria-label={copy.levels.listLabel}>
          {copy.levels.items.map((level, index) => (
            <div className="level-row" role="listitem" key={level.name}>
              <span className="level-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="level-name">{level.name}</span>
              <span className="level-topic">{level.topic}</span>
              <span className="level-state">{copy.levels.state}</span>
            </div>
          ))}
        </div>
        <p className="levels-note">
          <span aria-hidden="true">✳</span> {copy.levels.bossNote}
        </p>
      </section>

      <section className="safety-band" id="how-it-works" aria-labelledby="safety-title">
        <div className="page-width safety-inner">
          <div className="safety-mark" aria-hidden="true">
            <span>⌂</span>
          </div>
          <div className="safety-copy">
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy.safety.eyebrow}
            </p>
            <h2 id="safety-title">
              {copy.safety.titleFirst}
              <br />
              {copy.safety.titleSecond}
            </h2>
          </div>
          <div className="safety-details">
            <p>{copy.safety.description}</p>
            <div className="safety-key">
              <span>
                <i className="key-lock">⌑</i> {copy.safety.shared} <b>{copy.safety.readOnly}</b>
              </span>
              <span>
                <i className="key-copy">▤</i> {copy.safety.copy} <b>{copy.safety.resettable}</b>
              </span>
            </div>
          </div>
        </div>
      </section>

      <footer className="footer page-width">
        <Brand footer />
        <p>{copy.footer.tagline}</p>
        <a href="#home" className="back-top">
          {copy.footer.backToTop} ↑
        </a>
      </footer>
    </main>
  );
}

export default App;
