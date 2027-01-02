import { useState } from 'react';
import {
  MAX_ICS_BYTES, parseICalendar, planImport, summarizePlan,
} from '../lib/icalImport';

function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.readAsText(file);
  });
}

const fmt = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Lets an owner or managing agent bring in dates from another calendar (Airbnb, Booking.com,
 * Google...) as an .ics file. Shows exactly what will happen before anything changes.
 */
export default function IcalImportPanel({
  listing, rules, reservations, maintenanceBlocks = [], today, onApplyImport,
}) {
  const [state, setState] = useState({ status: 'idle', error: '', fileName: '', parsed: null, plan: null, done: '' });

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_ICS_BYTES) {
      setState({ status: 'idle', error: 'That file is larger than 1 MB. Export a smaller calendar.', fileName: '', parsed: null, plan: null, done: '' });
      return;
    }
    try {
      const text = await readFileText(file);
      const parsed = parseICalendar(text);
      if (parsed.error) {
        setState({ status: 'idle', error: parsed.error, fileName: file.name, parsed: null, plan: null, done: '' });
        return;
      }
      const plan = planImport({ listingId: listing.id, events: parsed.events, rules, reservations, maintenanceBlocks, today });
      setState({ status: 'preview', error: '', fileName: file.name, parsed, plan, done: '' });
    } catch (error) {
      setState({ status: 'idle', error: error.message, fileName: file.name, parsed: null, plan: null, done: '' });
    }
  };

  const { plan, parsed } = state;
  const importable = plan ? plan.add.length + plan.update.length : 0;
  const skipped = parsed ? parsed.skipped : null;

  const confirm = () => {
    const message = onApplyImport(listing.id, plan, state.fileName);
    setState((current) => ({ ...current, status: 'idle', plan: null, parsed: null, done: message }));
  };

  return (
    <section className="day-controls ical-import" aria-label={`Import calendar for ${listing.name}`}>
      <div className="day-controls-head">
        <h3>Import another calendar · {listing.name}</h3>
      </div>
      <p className="readonly-note">
        Export your Airbnb, Booking.com or Google calendar as an .ics file and upload it here. Clariva blocks those dates so they can’t be booked twice. Upload a fresh file any time to update them.
      </p>
      <label className="day-controls-field">Calendar file (.ics)
        <input type="file" className="drawer-input" accept=".ics,text/calendar" aria-label="Calendar file (.ics)" onChange={choose} />
      </label>
      {state.error && <div className="booking-error" role="alert">{state.error}</div>}
      {state.done && <div className="readonly-note day-controls-ok" role="status">{state.done}</div>}
      {plan && (
        <div className="ical-preview" aria-label="Import preview">
          <strong>{state.fileName}</strong>
          <div>{summarizePlan(plan)}</div>
          {(skipped.recurring + skipped.cancelled + skipped.invalid > 0 || parsed.truncated) && (
            <div className="readonly-note">
              Not imported: {[
                skipped.recurring ? `${skipped.recurring} repeating` : '',
                skipped.cancelled ? `${skipped.cancelled} cancelled` : '',
                skipped.invalid ? `${skipped.invalid} unreadable` : '',
                parsed.truncated ? 'events beyond the first 500' : '',
              ].filter(Boolean).join(', ')}.
            </div>
          )}
          {importable > 0 && (
            <ul className="ical-preview-list">
              {[...plan.add, ...plan.update].slice(0, 8).map((event) => (
                <li key={event.uid}>{fmt(event.in)} → {fmt(event.out)} · {event.summary}</li>
              ))}
              {importable > 8 && <li>…and {importable - 8} more</li>}
            </ul>
          )}
          {plan.conflicts.length > 0 && (
            <div className="readonly-note">Clashes left alone: {plan.conflicts.slice(0, 5).map((event) => `${fmt(event.in)} → ${fmt(event.out)}`).join('; ')}. Resolve those on the calendar first, then import again.</div>
          )}
          <div className="day-controls-buttons">
            <button type="button" className="btn btn-primary" disabled={importable === 0} onClick={confirm}>
              {importable === 0 ? 'Nothing new to import' : `Import ${importable} blocked ${importable === 1 ? 'stay' : 'stays'}`}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setState({ status: 'idle', error: '', fileName: '', parsed: null, plan: null, done: '' })}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
