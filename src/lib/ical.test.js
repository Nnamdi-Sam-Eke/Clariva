import { describe, expect, it } from 'vitest';
import { buildICalendar, foldLine, guestStayEvent, icsFileName, propertyEvents } from './ical';

const now = new Date('2026-11-16T10:00:00Z');

describe('iCalendar export', () => {
  it('writes all-day events with an exclusive end date and CRLF line endings', () => {
    const text = buildICalendar([{ uid: 'a1', in: '2026-12-01', out: '2026-12-04', summary: 'Stay at Villa Lagos' }], { now });
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text).toContain('DTSTART;VALUE=DATE:20261201');
    expect(text).toContain('DTEND;VALUE=DATE:20261204');
    expect(text).toContain('UID:a1@clariva.app');
    expect(text).toContain('DTSTAMP:20261116T100000Z');
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('escapes special characters and skips invalid date ranges', () => {
    const text = buildICalendar([
      { uid: 'ok', in: '2026-12-01', out: '2026-12-02', summary: 'Pool, patio; keys', description: 'Line one\nLine two' },
      { uid: 'bad', in: '2026-12-05', out: '2026-12-05', summary: 'Zero nights' },
    ], { now });
    expect(text).toContain('SUMMARY:Pool\\, patio\\; keys');
    expect(text).toContain('DESCRIPTION:Line one\\nLine two');
    expect(text).not.toContain('Zero nights');
  });

  it('folds long lines to 75 characters', () => {
    const folded = foldLine(`DESCRIPTION:${'x'.repeat(200)}`);
    folded.split('\r\n').forEach((line) => expect(line.length).toBeLessThanOrEqual(75));
    expect(folded.replace(/\r\n /g, '')).toBe(`DESCRIPTION:${'x'.repeat(200)}`);
  });

  it('turns a guest stay into an event with check-in details and marks requests tentative', () => {
    const listing = { name: 'Villa Lagos', location: 'Lekki', guestGuide: { checkIn: '3 PM', instructions: 'Use the side gate.' } };
    const event = guestStayEvent({ id: 'RES-1', in: '2026-12-01', out: '2026-12-03', status: 'pending', guestCount: 2 }, listing);
    expect(event.summary).toBe('Requested: Stay at Villa Lagos');
    expect(event.description).toContain('2 nights');
    expect(event.description).toContain('Check-in: 3 PM');
    expect(buildICalendar([event], { now })).toContain('STATUS:TENTATIVE');
  });

  it('builds a property calendar from stays, offline holds and maintenance, without cancelled bookings', () => {
    const events = propertyEvents({
      listing: { id: 'L1' },
      reservations: [
        { id: 'R1', listing: 'L1', guest: 'G1', in: '2026-12-01', out: '2026-12-03', status: 'confirmed' },
        { id: 'R2', listing: 'L1', guest: 'offline', offlineBooking: true, offlineGuestName: 'Walk-in', in: '2026-12-05', out: '2026-12-06', status: 'confirmed' },
        { id: 'R3', listing: 'L1', guest: 'G2', in: '2026-12-08', out: '2026-12-09', status: 'cancelled' },
        { id: 'R4', listing: 'L2', guest: 'G3', in: '2026-12-01', out: '2026-12-02', status: 'confirmed' },
      ],
      maintenanceBlocks: [{ id: 'M1', listing: 'L1', in: '2026-12-10', out: '2026-12-12', reason: 'Repainting' }],
      guestName: () => 'Sarah',
    });
    expect(events.map((event) => event.summary)).toEqual(['Sarah', 'Offline hold · Walk-in', 'Blocked · Repainting']);
  });

  it('makes safe file names', () => {
    expect(icsFileName('Villa Lagos · 2026-12-01')).toBe('villa-lagos-2026-12-01.ics');
    expect(icsFileName('')).toBe('clariva.ics');
  });
});
