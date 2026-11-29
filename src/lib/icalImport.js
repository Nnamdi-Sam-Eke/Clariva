import { addDays, fromISO, toISO } from './dayRules';

/**
 * Reads an .ics file (Airbnb, Booking.com, Google Calendar, ...) and turns its events into blocked
 * dates for one Clariva property. Pure functions: nothing here touches the browser, so the same
 * logic can later run server-side behind a live subscribe link.
 */

export const MAX_ICS_BYTES = 1024 * 1024;
export const MAX_ICS_EVENTS = 500;

const unfold = (text) => text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '');
const unescapeText = (value) => value
  .replace(/\\n/gi, ' ')
  .replace(/\\([,;\\])/g, '$1')
  .trim();

/** "20261224" or "20261224T150000Z" → { iso: '2026-12-24', timed: boolean } or null. */
function parseDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hh, mm, ss] = match;
  const iso = `${year}-${month}-${day}`;
  const real = fromISO(iso);
  if (Number.isNaN(real.getTime()) || toISO(real) !== iso) return null;
  return { iso, timed: hh !== undefined && `${hh}${mm}${ss}` !== '000000' };
}

function readProps(lines) {
  const props = {};
  lines.forEach((line) => {
    const colon = line.indexOf(':');
    if (colon < 1) return;
    const name = line.slice(0, colon).split(';')[0].toUpperCase();
    if (!(name in props)) props[name] = line.slice(colon + 1);
  });
  return props;
}

/** Returns { events, skipped: { recurring, cancelled, invalid }, truncated }. */
export function parseICalendar(text) {
  const result = { events: [], skipped: { recurring: 0, cancelled: 0, invalid: 0 }, truncated: false };
  if (typeof text !== 'string' || !/BEGIN:VCALENDAR/i.test(text)) return { ...result, error: 'This does not look like an iCalendar (.ics) file.' };
  const blocks = unfold(text).split(/BEGIN:VEVENT/i).slice(1);
  blocks.forEach((block, index) => {
    if (result.events.length >= MAX_ICS_EVENTS) {
      result.truncated = true;
      return;
    }
    const body = block.split(/END:VEVENT/i)[0];
    const props = readProps(body.split('\n').filter(Boolean));
    if (/^CANCELLED$/i.test((props.STATUS || '').trim())) { result.skipped.cancelled += 1; return; }
    if (props.RRULE) { result.skipped.recurring += 1; return; }
    const start = props.DTSTART ? parseDate(props.DTSTART) : null;
    if (!start) { result.skipped.invalid += 1; return; }
    const endRaw = props.DTEND ? parseDate(props.DTEND) : null;
    let out = endRaw ? endRaw.iso : addDays(start.iso, 1);
    if (out <= start.iso) out = addDays(start.iso, 1);
    result.events.push({
      uid: (props.UID || '').trim() || `no-uid-${start.iso}-${out}-${index}`,
      summary: unescapeText(props.SUMMARY || '') || 'Blocked (imported)',
      in: start.iso,
      out,
    });
  });
  return result;
}

const overlaps = (a, b) => a.in < b.out && a.out > b.in;

/**
 * Decides what an import would do, without changing anything.
 * Events already imported (same UID) are updated in place, so re-importing a fresh file is safe.
 */
export function planImport({ listingId, events, rules = [], reservations = [], maintenanceBlocks = [], today }) {
  const plan = { add: [], update: [], unchanged: [], conflicts: [], past: [] };
  const live = reservations.filter((item) => item.listing === listingId && !item.dayBlock && ['pending', 'confirmed'].includes(item.status));
  const maint = maintenanceBlocks.filter((item) => item.listing === listingId);
  events.forEach((event) => {
    if (event.out <= today) { plan.past.push(event); return; }
    const existing = rules.find((rule) => rule.listing === listingId && rule.source === 'ics' && rule.uid === event.uid);
    if (existing && existing.in === event.in && existing.out === event.out) { plan.unchanged.push(event); return; }
    const clash = [...live, ...maint].find((item) => overlaps(event, item));
    if (clash) { plan.conflicts.push({ ...event, with: clash.id }); return; }
    if (existing) plan.update.push({ ...event, ruleId: existing.id });
    else plan.add.push(event);
  });
  return plan;
}

/** Applies a plan to the rules array and returns the new array. */
export function applyImport(rules, listingId, plan, now = new Date().toISOString()) {
  const stamp = Date.parse(now) || Date.now();
  const byId = new Map(plan.update.map((event) => [event.ruleId, event]));
  const next = rules.map((rule) => {
    const event = byId.get(rule.id);
    return event ? { ...rule, in: event.in, out: event.out, note: event.summary.slice(0, 140), createdAt: now } : rule;
  });
  plan.add.forEach((event, index) => {
    next.push({
      id: `ICS-${stamp}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      listing: listingId,
      kind: 'block',
      in: event.in,
      out: event.out,
      note: event.summary.slice(0, 140),
      source: 'ics',
      uid: event.uid,
      createdAt: now,
    });
  });
  return next;
}

export function summarizePlan(plan) {
  const parts = [];
  if (plan.add.length) parts.push(`${plan.add.length} new`);
  if (plan.update.length) parts.push(`${plan.update.length} updated`);
  if (plan.unchanged.length) parts.push(`${plan.unchanged.length} already imported`);
  if (plan.conflicts.length) parts.push(`${plan.conflicts.length} skipped (clash with a Clariva booking)`);
  if (plan.past.length) parts.push(`${plan.past.length} past`);
  return parts.join(' · ') || 'Nothing to import';
}
