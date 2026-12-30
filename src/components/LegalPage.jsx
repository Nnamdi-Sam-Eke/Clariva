import { LEGAL_IS_DRAFT, LEGAL_PAGES, LEGAL_UPDATED } from '../legal/content';

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** A standalone page for the Terms of Service or Privacy Policy. Works without signing in. */
export default function LegalPage({ kind = 'terms', homeHref = './' }) {
  const page = LEGAL_PAGES[kind] || LEGAL_PAGES.terms;
  const other = kind === 'privacy' ? 'terms' : 'privacy';
  return (
    <div className="legal-page">
      <a className="skip-link" href="#legal-content">Skip to main content</a>
      <header className="legal-header">
        <a className="legal-brand" href={homeHref}>Clariva</a>
        <nav aria-label="Legal pages" className="legal-nav">
          <a href="?page=terms" aria-current={kind === 'terms' ? 'page' : undefined}>Terms of Service</a>
          <a href="?page=privacy" aria-current={kind === 'privacy' ? 'page' : undefined}>Privacy Policy</a>
        </nav>
      </header>
      <main id="legal-content" className="legal-body" tabIndex={-1}>
        {LEGAL_IS_DRAFT && (
          <div className="legal-draft" role="note">
            <strong>Draft.</strong> This text has not been reviewed by a lawyer and has gaps shown in [square brackets]. It is not legal advice.
          </div>
        )}
        <h1>{page.title}</h1>
        <p className="readonly-note">Last updated {LEGAL_UPDATED}</p>
        <p>{page.intro}</p>
        <nav aria-label={`${page.title} contents`} className="legal-toc">
          <ol>
            {page.sections.map((section) => (
              <li key={section.heading}><a href={`#${slug(section.heading)}`}>{section.heading}</a></li>
            ))}
          </ol>
        </nav>
        {page.sections.map((section) => (
          <section key={section.heading} aria-labelledby={slug(section.heading)}>
            <h2 id={slug(section.heading)}>{section.heading}</h2>
            {section.body.map((block) => (typeof block === 'string'
              ? <p key={block}>{block}</p>
              : <ul key={block.list[0]}>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>))}
          </section>
        ))}
        <p className="legal-footer-links">
          <a href={`?page=${other}`}>Read the {LEGAL_PAGES[other].title}</a>
          {' · '}
          <a href={homeHref}>Back to Clariva</a>
        </p>
      </main>
    </div>
  );
}
