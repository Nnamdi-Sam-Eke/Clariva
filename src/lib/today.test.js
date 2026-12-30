import { describe, expect, it } from 'vitest';
import { todayISO } from './today';

describe('todayISO', () => {
  it('uses the viewer’s own calendar day, whatever the time zone', () => {
    // Built from local parts, so the answer must be this day in every time zone.
    expect(todayISO(new Date(2027, 5, 15, 0, 30))).toBe('2027-06-15');
    expect(todayISO(new Date(2027, 5, 15, 23, 45))).toBe('2027-06-15');
    expect(todayISO(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
    expect(todayISO(new Date(2028, 1, 29, 12, 0))).toBe('2028-02-29');
    expect(todayISO(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });

  it('pads single-digit months and days', () => {
    expect(todayISO(new Date(2027, 2, 4, 9, 0))).toBe('2027-03-04');
  });

  it('defaults to now', () => {
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
