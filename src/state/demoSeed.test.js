import { beforeEach, describe, expect, it } from 'vitest';
import { SEED_RAW, SEED_SHIFT_DAYS, shiftSeedDate } from '../data';
import { rollDemoSeedForward } from './demoSeed';

const KEY = 'clariva.reservations.v1';

describe('demo seed stays relative to today', () => {
  beforeEach(() => window.localStorage.clear());

  it('moves old saved seed reservations forward but leaves reservations you created alone', () => {
    const mine = { id: 'RES-MINE', listing: 'L1', guest: 'G1', in: '2026-09-01', out: '2026-09-03', status: 'confirmed', tasks: [] };
    window.localStorage.setItem(KEY, JSON.stringify([...SEED_RAW.reservations, mine]));
    rollDemoSeedForward();
    const saved = JSON.parse(window.localStorage.getItem(KEY));
    const first = SEED_RAW.reservations[0];
    expect(saved.find((item) => item.id === first.id).in).toBe(shiftSeedDate(first.in));
    expect(saved.find((item) => item.id === 'RES-MINE')).toEqual(mine);
  });

  it('does nothing when the saved demo is already current, and is safe to run twice', () => {
    const current = SEED_RAW.reservations.map((item) => ({ ...item, in: shiftSeedDate(item.in), out: shiftSeedDate(item.out) }));
    window.localStorage.setItem(KEY, JSON.stringify(current));
    rollDemoSeedForward();
    rollDemoSeedForward();
    expect(JSON.parse(window.localStorage.getItem(KEY))).toEqual(current);
  });

  it('shifts dates by the same number of days as the seed constants', () => {
    expect(shiftSeedDate('2026-08-26')).toBe(shiftSeedDate('2026-08-26', SEED_SHIFT_DAYS));
    expect(shiftSeedDate('2026-08-26T10:00:00')).toMatch(/T10:00:00$/);
    expect(shiftSeedDate('not a date')).toBe('not a date');
  });
});
