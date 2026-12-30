import { useState } from 'react';
import {
  CURRENCIES, CURRENCY_CODES, NEW_LISTING_CURRENCY, checkAmount, formatMoney, isCurrency, readCurrency,
} from '../lib/money';

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const text = content.replace(/^\uFEFF/, '');

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(field.trim());
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one listing.');

  const headers = rows[0].map((header) => header.toLowerCase().replace(/[\s_-]+/g, ''));
  const aliases = {
    title: 'name',
    property: 'name',
    nightlyrate: 'rate',
    price: 'rate',
    area: 'location',
    occupancy: 'occ',
  };
  return rows.slice(1).map((cells) => Object.fromEntries(
    headers.map((header, index) => [aliases[header] || header, cells[index] || '']),
  ));
}

export function parseListingImport(content) {
  const trimmed = content.trim();
  if (!trimmed) throw new Error('Add listing data or choose a CSV/JSON file first.');

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch {
      throw new Error('Could not read JSON. Check the brackets, commas, and quotation marks.');
    }
    const rows = Array.isArray(data) ? data : data?.listings;
    if (!Array.isArray(rows)) throw new Error('JSON must be a listings array or an object with a listings array.');
    return rows;
  }

  return parseCsvRows(trimmed);
}

export function previewListingImport(rows, existingListings = [], { defaultCurrency = NEW_LISTING_CURRENCY } = {}) {
  const knownNames = new Set(
    existingListings.map((listing) => String(listing.name || '').trim().toLowerCase()).filter(Boolean),
  );

  return rows.map((row, index) => {
    const name = String(row?.name || '').trim();
    const rate = Number(row?.rate);
    const normalizedName = name.toLowerCase();
    const readCode = readCurrency(row?.currency);
    const currency = readCode || defaultCurrency;
    let issue = '';

    if (!name) issue = 'Listing name is required.';
    else if (readCode === null) issue = 'Currency must be NGN (naira) or USD (dollars).';
    else if (!Number.isFinite(rate) || rate <= 0) issue = 'Enter a nightly rate greater than 0.';
    else if (checkAmount(rate, currency)) issue = checkAmount(rate, currency);
    else if (knownNames.has(normalizedName)) issue = 'Duplicate name; this listing will be skipped.';

    if (name && !issue) knownNames.add(normalizedName);
    return {
      ...row,
      name,
      type: String(row?.type || 'Apartment').trim() || 'Apartment',
      rate,
      currency,
      location: String(row?.location || row?.area || '').trim(),
      status: issue ? (issue.startsWith('Duplicate') ? 'duplicate' : 'error') : 'ready',
      issue,
      rowNumber: index + 1,
    };
  });
}

export default function ListingImportView({ context }) {
  const {
    importListings, currentRole, currentOwner, currentAgent, listings = [], setStatusMessage, agentSettings = {},
  } = context;
  const savedCurrency = agentSettings[currentRole === 'owner' ? currentOwner : currentAgent]?.listingDefaults?.currency;
  const [defaultCurrency, setDefaultCurrency] = useState(isCurrency(savedCurrency) ? savedCurrency : NEW_LISTING_CURRENCY);
  const [raw, setRaw] = useState(`[
  { "name": "Palm Court Studio", "type": "Studio", "rate": 45000, "location": "Lekki" },
  { "name": "Harbour Loft", "type": "Loft · 2bd", "rate": 90000, "location": "Victoria Island" }
]`);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const updateContent = (content) => {
    setRaw(content);
    setPreview(null);
    setError('');
    setResult(null);
  };

  const review = () => {
    setError('');
    setResult(null);
    try {
      setPreview(previewListingImport(parseListingImport(raw), listings, { defaultCurrency }));
    } catch (parseError) {
      setPreview(null);
      setError(parseError instanceof Error ? parseError.message : 'Could not read listing data.');
    }
  };

  const importReadyListings = () => {
    const ready = preview?.filter((listing) => listing.status === 'ready') || [];
    if (!ready.length) return;
    if (typeof importListings !== 'function') {
      setError('Listing import is unavailable right now. Please try again later.');
      return;
    }

    const summary = importListings(ready, {
      mode: 'new',
      ownerId: currentRole === 'owner' ? currentOwner : null,
      agentId: currentRole === 'agent' ? currentAgent : null,
    });
    if (!summary || summary.errors) {
      setError(summary?.message || 'The import did not complete. Please try again.');
      return;
    }
    setResult(summary);
    setPreview(null);
    setStatusMessage?.(summary.message);
  };

  const readyCount = preview?.filter((listing) => listing.status === 'ready').length || 0;
  const duplicateCount = preview?.filter((listing) => listing.status === 'duplicate').length || 0;
  const errorCount = preview?.filter((listing) => listing.status === 'error').length || 0;

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Import listings</h1>
          <div className="page-sub">Bring listing details into Clariva, review them, then confirm what to add.</div>
        </div>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>Choose how to import</h2>
        <div style={{ border: '1px solid var(--teal)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
          <strong>Import as new · available now</strong>
          <div className="readonly-note" style={{ marginTop: 4 }}>
            Creates independent Clariva listings from the data you provide. Later changes at the source will not update these listings.
          </div>
        </div>
        <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, color: 'var(--ink-faint)' }}>
          <strong>Import as synced · not available yet</strong>
          <div className="readonly-note" style={{ marginTop: 4 }}>
            Live updates require a supported provider connection and credentials. A source URL alone cannot keep listings in sync, so Clariva will not label this import as synced until that connection is implemented.
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Add listing data</h2>
            <div className="readonly-note">Paste JSON or CSV, or choose a .json/.csv file. Required: name and nightly rate.</div>
          </div>
          <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
            Choose file
            <input
              aria-label="Choose listing file"
              type="file"
              accept=".json,.csv,application/json,text/csv"
              style={{ display: 'none' }}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  updateContent(await file.text());
                } catch {
                  setError('Could not read that file. Choose a valid CSV or JSON file.');
                }
                event.target.value = '';
              }}
            />
          </label>
        </div>
        <div className="readonly-note" style={{ marginTop: 12 }}>
          CSV headers: <code>name,type,rate,location</code>, plus an optional <code>currency</code> (NGN or USD). JSON fields: <code>name</code>, <code>type</code>, <code>rate</code>, <code>location</code>, <code>currency</code>. Rows without a currency use the default below.
        </div>
        <label style={{ display: 'block', marginTop: 8 }}>
          <span className="readonly-note">Default currency</span>
          <select className="role-select" style={{ display: 'block', marginTop: 4 }} value={defaultCurrency} onChange={(event) => { setDefaultCurrency(event.target.value); setPreview(null); setResult(null); }}>
            {CURRENCY_CODES.map((code) => <option key={code} value={code}>{CURRENCIES[code].label}</option>)}
          </select>
        </label>
        <label style={{ display: 'block', marginTop: 8 }}>
          <span className="readonly-note">Listing data</span>
          <textarea
            aria-label="Listing data"
            className="role-select"
            style={{ width: '100%', marginTop: 4, minHeight: 180, fontFamily: 'var(--mono, monospace)', fontSize: 12 }}
            value={raw}
            onChange={(event) => updateContent(event.target.value)}
          />
        </label>
        <button className="btn btn-primary" type="button" style={{ marginTop: 12 }} onClick={review}>
          Review import
        </button>

        {error && <div className="app-alert" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        {preview && (
          <section aria-label="Import preview" style={{ marginTop: 16 }}>
            <h2 style={{ fontSize: 16 }}>Review before adding</h2>
            <div className="readonly-note" role="status">
              {readyCount} ready · {duplicateCount} duplicate{duplicateCount === 1 ? '' : 's'} · {errorCount} need fixing
            </div>
            <div className="card table-card" style={{ marginTop: 10, overflowX: 'auto' }}>
              <table>
                <thead><tr><th>Listing</th><th>Type</th><th>Nightly rate</th><th>Location</th><th>Result</th></tr></thead>
                <tbody>
                  {preview.map((listing) => (
                    <tr key={listing.rowNumber}>
                      <td>{listing.name || `Row ${listing.rowNumber}`}</td>
                      <td>{listing.type}</td>
                      <td>{Number.isFinite(listing.rate) ? formatMoney(listing.rate, listing.currency) : '—'}</td>
                      <td>{listing.location || '—'}</td>
                      <td>{listing.status === 'ready' ? 'Ready to add' : listing.issue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn btn-primary" type="button" style={{ marginTop: 12 }} onClick={importReadyListings} disabled={!readyCount}>
              Import {readyCount} listing{readyCount === 1 ? '' : 's'} as new
            </button>
          </section>
        )}
        {result && (
          <div className="readonly-note" role="status" style={{ marginTop: 12 }}>
            Added {result.created} listing{result.created === 1 ? '' : 's'}; skipped {result.skipped} duplicates and found {result.errors} invalid rows.
          </div>
        )}
      </div>
    </div>
  );
}
