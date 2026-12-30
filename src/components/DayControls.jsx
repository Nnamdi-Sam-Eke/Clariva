import { useEffect, useState } from 'react';
import { addDays, describeRule, nightsBetween } from '../lib/dayRules';
import { MAX_AMOUNT, formatMoney, listingCurrency } from '../lib/money';

const ACTIONS = [
  { value: 'block', label: 'Block these dates' },
  { value: 'price', label: 'Set a nightly price' },
  { value: 'minstay', label: 'Set a minimum stay' },
];

/**
 * Day-level controls for one property: block or price a range, set a minimum stay, or save any of
 * those as a named seasonal rule. The calendar owns the selected range so clicking days and typing
 * dates stay in sync.
 */
export default function DayControls({
  listing, rules, range, onRangeChange, onApply, onRemoveRule, today,
}) {
  const currency = listingCurrency(listing);
  const [action, setAction] = useState('block');
  const [rate, setRate] = useState('');
  const [minNights, setMinNights] = useState('2');
  const [seasonal, setSeasonal] = useState(false);
  const [season, setSeason] = useState('');
  const [yearly, setYearly] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  useEffect(() => { setMessage({ type: '', text: '' }); }, [listing.id]);

  const last = range.end || range.start;
  const out = range.start ? addDays(last, 1) : '';
  const nights = range.start ? nightsBetween(range.start, out) : 0;
  const listingRules = rules
    .filter((rule) => rule.listing === listing.id && rule.out > today)
    .sort((a, b) => a.in.localeCompare(b.in));

  const run = (name) => {
    if (!range.start) {
      setMessage({ type: 'error', text: 'Choose the dates first — click a day on the calendar, or type them below.' });
      return;
    }
    if (seasonal && !season.trim() && ['block', 'price', 'minstay'].includes(name)) {
      setMessage({ type: 'error', text: 'Give the season a name, or untick “Save as a named season”.' });
      return;
    }
    const error = onApply(listing.id, name, {
      in: range.start,
      out,
      rate,
      minNights,
      season: seasonal ? season.trim() : '',
      yearly: seasonal && yearly,
    });
    setMessage(error ? { type: 'error', text: error } : { type: 'ok', text: 'Saved. The calendar and booking now use these rules.' });
  };

  return (
    <section className="day-controls" aria-label={`Day controls for ${listing.name}`}>
      <div className="day-controls-head">
        <h3>Edit dates · {listing.name}</h3>
        <span className="readonly-note">Click a day or two days on the calendar to pick a range.</span>
      </div>

      <div className="day-controls-range">
        <label>From
          <input
            type="date"
            className="drawer-input"
            aria-label="Rule start date"
            min={today}
            value={range.start || ''}
            onChange={(event) => onRangeChange({ start: event.target.value, end: range.end && range.end >= event.target.value ? range.end : '' })}
          />
        </label>
        <label>To (last night)
          <input
            type="date"
            className="drawer-input"
            aria-label="Rule end date"
            min={range.start || today}
            value={range.end || ''}
            onChange={(event) => onRangeChange({ start: range.start, end: event.target.value })}
          />
        </label>
        <div className="day-controls-count" aria-live="polite">{nights ? `${nights} night${nights === 1 ? '' : 's'} selected` : 'No dates selected'}</div>
        {range.start && <button type="button" className="chip-link" onClick={() => onRangeChange({ start: '', end: '' })}>Clear selection</button>}
      </div>

      <fieldset className="day-controls-actions">
        <legend>What should happen on these dates?</legend>
        {ACTIONS.map((item) => (
          <label key={item.value} className={`day-action${action === item.value ? ' on' : ''}`}>
            <input type="radio" name="day-action" value={item.value} checked={action === item.value} onChange={() => setAction(item.value)} />
            {item.label}
          </label>
        ))}
      </fieldset>

      {action === 'price' && (
        <label className="day-controls-field">Nightly price
          <input type="number" className="drawer-input" min="1" max={MAX_AMOUNT[currency]} inputMode="numeric" value={rate} onChange={(event) => setRate(event.target.value)} placeholder={`Usually ${formatMoney(listing.rate, currency)}`} />
        </label>
      )}
      {action === 'minstay' && (
        <label className="day-controls-field">Minimum nights
          <input type="number" className="drawer-input" min="1" max="90" inputMode="numeric" value={minNights} onChange={(event) => setMinNights(event.target.value)} />
        </label>
      )}

      <label className="day-controls-check">
        <input type="checkbox" checked={seasonal} onChange={(event) => setSeasonal(event.target.checked)} />
        Save as a named season
      </label>
      {seasonal && (
        <div className="day-controls-season">
          <label className="day-controls-field">Season name
            <input type="text" className="drawer-input" maxLength="60" value={season} onChange={(event) => setSeason(event.target.value)} placeholder="e.g. Christmas, Easter break" />
          </label>
          <label className="day-controls-check">
            <input type="checkbox" checked={yearly} onChange={(event) => setYearly(event.target.checked)} />
            Repeat every year
          </label>
        </div>
      )}

      <div className="day-controls-buttons">
        <button type="button" className="btn btn-primary" onClick={() => run(action)}>
          {action === 'block' ? 'Block dates' : action === 'price' ? 'Apply price' : 'Apply minimum stay'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => run('unblock')}>Open blocked dates</button>
        <button type="button" className="btn btn-ghost" onClick={() => run('reset')}>Reset to normal</button>
      </div>
      {message.text && <div className={message.type === 'error' ? 'booking-error' : 'readonly-note day-controls-ok'} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</div>}

      <div className="day-controls-list">
        <h4>Active rules</h4>
        {listingRules.length === 0 ? <p className="readonly-note">No custom rules. Every night uses the standard {formatMoney(listing.rate, currency)} rate with no minimum stay.</p> : (
          <ul>
            {listingRules.map((rule) => (
              <li key={rule.id}>
                <span>{describeRule(rule, currency)}</span>
                <button type="button" className="chip-link" aria-label={`Remove rule: ${describeRule(rule, currency)}`} onClick={() => onRemoveRule(rule.id)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
