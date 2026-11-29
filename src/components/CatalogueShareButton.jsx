import { useState } from 'react';

export default function CatalogueShareButton({ createLink, disabled = false, listings = [] }) {
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const copy = async (value) => {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(value);
    return true;
  };

  const makeLink = async () => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const token = await createLink();
      if (typeof token !== 'string' || !token) throw new Error('The catalogue link could not be created.');
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('catalogue', token);
      const nextLink = url.toString();
      setLink(nextLink);
      try {
        const copied = await copy(nextLink);
        setMessage(copied ? 'Catalogue link copied.' : 'Link ready. Select and copy the link below.');
      } catch {
        setMessage('Link ready. Select and copy the link below.');
      }
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : 'The catalogue link could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const copyAgain = async () => {
    setMessage('');
    setError('');
    try {
      const copied = await copy(link);
      setMessage(copied ? 'Catalogue link copied.' : 'Select and copy the link below.');
    } catch {
      setMessage('Could not copy automatically. Select and copy the link below.');
    }
  };

  return (
    <div className="catalogue-share-control">
      <button className="btn btn-primary" type="button" onClick={makeLink} disabled={disabled || busy || listings.length === 0}>
        {busy ? 'Creating link…' : 'Copy catalogue link'}
      </button>
      {disabled && <div className="readonly-note">Catalogue sharing requires a signed-in owner or agent account.</div>}
      {link && (
        <div className="catalogue-share-link">
          <label>
            <span className="sr-only">Shared catalogue link</span>
            <input aria-label="Shared catalogue link" value={link} readOnly onFocus={(event) => event.target.select()} />
          </label>
          <button className="btn btn-ghost" type="button" onClick={copyAgain}>Copy link again</button>
        </div>
      )}
      {message && <div className="readonly-note" role="status">{message}</div>}
      {error && <div className="readonly-note" role="alert">{error}</div>}
    </div>
  );
}
