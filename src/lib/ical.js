/**
 * iCalendar (.ics) export. Stays are all-day events from check-in to check-out; DTEND is
 * exclusive in iCalendar, so the check-out date is used as-is. Works offline, no server needed.
 */

const PRODID = '-//Clariva//Stays//EN';

function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545 asks for lines of at most 75 octets; longer lines are folded with CRLF + space. */
export function foldLine(line) {
  if (line.length <= 73) return line;
  const parts = [];
  let rest = line;
  parts.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest.length > 72) {
    parts.push(` ${rest.slice(0, 72)}`);
    rest = rest.slice(72);
  }
  if (rest.length) parts.push(` ${rest}`);
  return parts.join('\r\n');
}

function compactDate(isoDate) {
  return String(isoDate).slice(0, 10).replace(/-/g, '');
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function validRange(stay) {
  return /^\d{4}-\d{2}-\d{2}$/.test(stay?.in || '') && /^\d{4}-\d{2}-\d{2}$/.test(stay?.out || '') && stay.in < stay.out;
}

/**
 * @param {Array<{uid:string,in:string,out:string,summary:string,description?:string,location?:string,status?:string}>} events
 */
export function buildICalendar(events, { name = 'Clariva stays', now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
  ];
  events.filter(validRange).forEach((event) => {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeText(event.uid)}@clariva.app`);
    lines.push(`DTSTAMP:${stamp(now)}`);
    lines.push(`DTSTART;VALUE=DATE:${compactDate(event.in)}`);
    lines.push(`DTEND;VALUE=DATE:${compactDate(event.out)}`);
    lines.push(`SUMMARY:${escapeText(event.summary)}`);
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    lines.push(`STATUS:${event.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'}`);
    lines.push('TRANSP:OPAQUE');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

function nights(stay) {
  return Math.round((new Date(`${stay.out}T00:00:00Z`) - new Date(`${stay.in}T00:00:00Z`)) / 86400000);
}

/** A guest's own stay → one calendar event with the practical details they need on the day. */
export function guestStayEvent(reservation, listing) {
  const guide = listing?.guestGuide || {};
  const details = [
    `${nights(reservation)} night${nights(reservation) === 1 ? '' : 's'}`,
    reservation.guestCount ? `${reservation.guestCount} guest${reservation.guestCount === 1 ? '' : 's'}` : '',
    guide.checkIn ? `Check-in: ${guide.checkIn}` : '',
    guide.checkOut ? `Check-out: ${guide.checkOut}` : '',
    guide.instructions ? `Arrival: ${guide.instructions}` : '',
    reservation.status === 'pending' ? 'Waiting for your host to confirm this request.' : '',
    `Reference: ${reservation.id}`,
  ].filter(Boolean);
  return {
    uid: `stay-${reservation.id}`,
    in: reservation.in,
    out: reservation.out,
    summary: `${reservation.status === 'pending' ? 'Requested: ' : ''}Stay at ${listing?.name || 'your booking'}`,
    location: listing?.location || listing?.area || '',
    description: details.join('\n'),
    status: reservation.status,
  };
}

/** A property calendar for owners/agents: stays, offline holds and maintenance blocks. */
export function propertyEvents({ listing, reservations = [], maintenanceBlocks = [], guestName = () => 'Guest' }) {
  const stays = reservations
    .filter((item) => item.listing === listing.id && ['pending', 'confirmed'].includes(item.status))
    .map((item) => ({
      uid: `res-${item.id}`,
      in: item.in,
      out: item.out,
      summary: item.offlineBooking
        ? `Offline hold${item.offlineGuestName ? ` · ${item.offlineGuestName}` : ''}`
        : `${item.status === 'pending' ? 'Request: ' : ''}${guestName(item.guest)}`,
      description: [item.request && item.request !== '—' ? item.request : '', `Reference: ${item.id}`].filter(Boolean).join('\n'),
      status: item.status,
    }));
  const blocks = maintenanceBlocks
    .filter((item) => item.listing === listing.id)
    .map((item) => ({
      uid: `maint-${item.id}`,
      in: item.in,
      out: item.out,
      summary: `Blocked · ${item.reason || 'Maintenance'}`,
      status: 'confirmed',
    }));
  return [...stays, ...blocks].sort((a, b) => a.in.localeCompare(b.in));
}

export function icsFileName(label) {
  const slug = String(label || 'clariva').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'clariva'}.ics`;
}

/** Triggers a browser download of an .ics file. Returns false when it cannot (SSR/tests). */
export function downloadICalendar(fileName, content) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
