/** The "Getting started" checklist shown on each role's home screen. */
export default function GettingStarted({
  guide, name, onAction, onHide,
}) {
  const first = String(name || '').trim().split(/\s+/)[0];
  const fresh = guide.doneCount === 0;
  const heading = guide.complete
    ? 'You’re all set'
    : fresh ? `Welcome${first ? `, ${first}` : ''} — let’s get you set up` : 'Getting started';
  return (
    <section className="card getting-started" aria-labelledby="getting-started-title">
      <div className="getting-started-head">
        <div>
          <h2 id="getting-started-title">{heading}</h2>
          <p className="readonly-note" role="status">
            {guide.complete
              ? 'Everything on the list is done. You can hide this now; it stays in Settings if you need it again.'
              : `${guide.doneCount} of ${guide.total} done`}
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onHide}>Hide guide</button>
      </div>
      <ol className="getting-started-steps">
        {guide.steps.map((step) => (
          <li key={step.id} className={step.done ? 'done' : ''}>
            <span className="getting-started-mark" aria-hidden="true">{step.done ? '✓' : ''}</span>
            <div className="getting-started-copy">
              <strong>
                {step.title}
                {step.optional && <span className="getting-started-optional"> (optional)</span>}
                <span className="sr-only">{step.done ? ' — done' : ' — not done yet'}</span>
              </strong>
              <span className="readonly-note">{step.detail}</span>
            </div>
            {!step.done && (
              <button type="button" className="btn btn-ghost" aria-label={`${step.cta}: ${step.title}`} onClick={() => onAction(step)}>
                {step.cta}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
