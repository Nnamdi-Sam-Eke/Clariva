import { describe, expect, it } from 'vitest';
import { applyImport, parseICalendar, planImport, summarizePlan } from './icalImport';

const ics = (events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.map((body) => `BEGIN:VEVENT\r\n${body}\r\nEND:VEVENT`).join('\r\n')}\r\nEND:VCALENDAR\r\n`;

describe('iCal import', () => {
  it('reads all-day and timed events, folded lines and escaped text', () => {
    const parsed = parseICalendar(ics([
      'UID:a@airbnb\r\nDTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261228\r\nSUMMARY:Reserved',
      'UID:b\r\nDTSTART:20270105T150000Z\r\nDTEND:20270108T110000Z\r\nSUMMARY:Booking\\, Lagos\r\n  trip',
      'UID:c\r\nDTSTART:20270110T090000\r\nDTEND:20270110T170000\r\nSUMMARY:One day',
    ]));
    expect(parsed.events).toEqual([
      { uid: 'a@airbnb', summary: 'Reserved', in: '2026-12-24', out: '2026-12-28' },
      { uid: 'b', summary: 'Booking, Lagos trip', in: '2027-01-05', out: '2027-01-08' },
      { uid: 'c', summary: 'One day', in: '2027-01-10', out: '2027-01-11' },
    ]);
  });

  it('skips cancelled, recurring and invalid events and rejects non-calendar files', () => {
    const parsed = parseICalendar(ics([
      'UID:1\r\nDTSTART;VALUE=DATE:20261224\r\nSTATUS:CANCELLED',
      'UID:2\r\nDTSTART;VALUE=DATE:20261224\r\nRRULE:FREQ=WEEKLY',
      'UID:3\r\nDTSTART;VALUE=DATE:20261399',
      'UID:4',
    ]));
    expect(parsed.events).toEqual([]);
    expect(parsed.skipped).toEqual({ recurring: 1, cancelled: 1, invalid: 2 });
    expect(parseICalendar('hello').error).toMatch(/does not look like/);
  });

  it('plans adds, updates, repeats, clashes and past events, and applies them idempotently', () => {
    const events = [
      { uid: 'new', summary: 'Reserved', in: '2027-03-01', out: '2027-03-04' },
      { uid: 'moved', summary: 'Reserved', in: '2027-04-02', out: '2027-04-05' },
      { uid: 'same', summary: 'Reserved', in: '2027-05-01', out: '2027-05-03' },
      { uid: 'clash', summary: 'Reserved', in: '2027-06-01', out: '2027-06-03' },
      { uid: 'old', summary: 'Reserved', in: '2026-01-01', out: '2026-01-03' },
    ];
    const rules = [
      { id: 'R1', listing: 'L1', kind: 'block', source: 'ics', uid: 'moved', in: '2027-04-01', out: '2027-04-04' },
      { id: 'R2', listing: 'L1', kind: 'block', source: 'ics', uid: 'same', in: '2027-05-01', out: '2027-05-03' },
    ];
    const reservations = [{ id: 'RES-1', listing: 'L1', status: 'confirmed', in: '2027-06-02', out: '2027-06-05' }];
    const plan = planImport({ listingId: 'L1', events, rules, reservations, today: '2026-11-23' });
    expect(plan.add.map((e) => e.uid)).toEqual(['new']);
    expect(plan.update.map((e) => e.uid)).toEqual(['moved']);
    expect(plan.unchanged.map((e) => e.uid)).toEqual(['same']);
    expect(plan.conflicts.map((e) => e.uid)).toEqual(['clash']);
    expect(plan.past.map((e) => e.uid)).toEqual(['old']);
    expect(summarizePlan(plan)).toBe('1 new · 1 updated · 1 already imported · 1 skipped (clash with a Clariva booking) · 1 past');

    const next = applyImport(rules, 'L1', plan);
    expect(next).toHaveLength(3);
    expect(next.find((r) => r.id === 'R1')).toMatchObject({ in: '2027-04-02', out: '2027-04-05' });
    expect(next.find((r) => r.uid === 'new')).toMatchObject({ kind: 'block', source: 'ics', in: '2027-03-01' });
    const again = planImport({ listingId: 'L1', events, rules: next, reservations, today: '2026-11-23' });
    expect(again.add).toHaveLength(0);
    expect(again.update).toHaveLength(0);
    expect(again.unchanged).toHaveLength(3);
  });
});
