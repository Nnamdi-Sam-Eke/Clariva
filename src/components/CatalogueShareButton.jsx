import { useState } from 'react';

function fallbackCopy(value) {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let copied = false;
  try {
    copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export default function CatalogueShareButton({ createLink, disabled = false, listings = [] }) {
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const copy = async (value) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      // Fall back to execCommand inside restricted iframes or non-secure previews.
    }
    return fallbackCopy(value);
  };

  const makeLink = async () => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const outcome = await createLink();
      const token = typeof outcome === 'string' ? outcome : outcome?.token;
      const warning = typeof outcome === 'object' && outcome?.warning ? outcome.warning : '';
      if (typeof token !== 'string' || !token) throw new Error('The catalogue link could not be created.');
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('catalogue', token);
      const nextLink = url.toString();
      setLink(nextLink);
      const copied = await copy(nextLink);
      if (warning) {
        setError(warning);
        setMessage(copied ? 'Link copied for this browser.' : 'Link ready below.');
      } else {
        setMessage(copied ? 'Catalogue link copied.' : 'Link ready. Select and copy the link below.');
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
    const copied = await copy(link);
    setMessage(copied ? 'Catalogue link copied.' : 'Could not copy automatically. Select and copy the link below.');
  };

  const noListings = listings.length === 0;

  return (
    <div className="catalogue-share-control">
      <button className="btn btn-primary" type="button" onClick={makeLink} disabled={disabled || busy || noListings}>
        {busy ? 'Creating link…' : 'Copy catalogue link'}
      </button>
      {disabled && <div className="readonly-note">Catalogue sharing requires a signed-in owner or agent account.</div>}
      {!disabled && noListings && <div className="readonly-note">Add a published listing to share your catalogue.</div>}
      {link && (
        <div className="catalogue-share-link">
          <label>
            <span className="sr-only">Shared catalogue link</span>
            <input aria-label="Shared catalogue link" value={link} readOnly onFocus={(event) => event.target.select()} />
          </label>
          <button className="btn btn-ghost" type="button" onClick={copyAgain}>Copy link again</button>
        </div>
      )}
      {message && <div className="catalogue-share-status" role="status">{message}</div>}
      {error && <div className="catalogue-share-error" role="alert">{error}</div>}
    </div>
  );
}
