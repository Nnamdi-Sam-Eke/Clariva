import { describe, expect, it } from 'vitest';
import {
  applyRuleAction, blockedRanges, checkStayRules, isRuleArray, nightsBetween, priceStay, resolveDay, validateRuleInput,
} from './dayRules';

const listing = { id: 'L1', rate: 100, cleaningFee: 20 };
const rule = (extra) => ({ id: `R${Math.random()}`, listing: 'L1', createdAt: '2026-01-01T00:00:00Z', ...extra });

describe('day rules', () => {
  it('uses the listing rate when nothing overrides a night', () => {
    expect(resolveDay(listing, '2026-12-01', [])).toMatchObject({ blocked: false, rate: 100, minNights: 1, customRate: false });
  });

  it('applies price, block and minimum-stay rules to the nights they cover only', () => {
    const rules = [
      rule({ kind: 'rate', in: '2026-12-20', out: '2026-12-27', rate: 250 }),
      rule({ kind: 'block', in: '2026-12-10', out: '2026-12-12' }),
      rule({ kind: 'minstay', in: '2026-12-20', out: '2027-01-02', minNights: 3 }),
    ];
    expect(resolveDay(listing, '2026-12-26', rules).rate).toBe(250);
    expect(resolveDay(listing, '2026-12-27', rules).rate).toBe(100);
    expect(resolveDay(listing, '2026-12-11', rules).blocked).toBe(true);
    expect(resolveDay(listing, '2026-12-12', rules).blocked).toBe(false);
    expect(resolveDay(listing, '2026-12-21', rules).minNights).toBe(3);
  });

  it('lets a one-off rule beat a seasonal one, and the newest of equals win', () => {
    const rules = [
      rule({ kind: 'rate', in: '2026-12-01', out: '2027-01-05', rate: 200, season: 'Festive' }),
      rule({ kind: 'rate', in: '2026-12-24', out: '2026-12-26', rate: 400 }),
      rule({ kind: 'rate', in: '2026-12-24', out: '2026-12-26', rate: 450, createdAt: '2026-02-01T00:00:00Z' }),
    ];
    expect(resolveDay(listing, '2026-12-10', rules).rate).toBe(200);
    expect(resolveDay(listing, '2026-12-25', rules).rate).toBe(450);
  });

  it('repeats yearly seasonal rules, including ones that span new year', () => {
    const rules = [rule({ kind: 'rate', in: '2026-12-20', out: '2027-01-03', rate: 300, season: 'Festive', yearly: true })];
    expect(resolveDay(listing, '2028-12-25', rules).rate).toBe(300);
    expect(resolveDay(listing, '2029-01-02', rules).rate).toBe(300);
    expect(resolveDay(listing, '2029-01-03', rules).rate).toBe(100);
    expect(resolveDay(listing, '2028-06-01', rules).rate).toBe(100);
  });

  it('prices a stay night by night and groups equal nights', () => {
    const rules = [rule({ kind: 'rate', in: '2026-12-02', out: '2026-12-03', rate: 150 })];
    const quote = priceStay(listing, '2026-12-01', '2026-12-04', rules);
    expect(quote.count).toBe(3);
    expect(quote.subtotal).toBe(350);
    expect(quote.total).toBe(370);
    expect(quote.groups).toEqual([{ rate: 100, count: 1 }, { rate: 150, count: 1 }, { rate: 100, count: 1 }]);
  });

  it('rejects blocked nights for everyone and short stays only for guests', () => {
    const rules = [
      rule({ kind: 'block', in: '2026-12-10', out: '2026-12-12' }),
      rule({ kind: 'minstay', in: '2026-12-20', out: '2026-12-30', minNights: 3 }),
    ];
    expect(checkStayRules(listing, '2026-12-09', '2026-12-11', rules, { enforceMinStay: false })).toMatch(/not available/);
    expect(checkStayRules(listing, '2026-12-21', '2026-12-22', rules)).toMatch(/minimum stay of 3 nights/);
    expect(checkStayRules(listing, '2026-12-21', '2026-12-22', rules, { enforceMinStay: false })).toBe('');
    expect(checkStayRules(listing, '2026-12-21', '2026-12-24', rules)).toBe('');
  });

  it('unblocks part of a range by splitting the rule', () => {
    const start = [rule({ id: 'R1', kind: 'block', in: '2026-12-01', out: '2026-12-10' })];
    const next = applyRuleAction(start, 'L1', 'unblock', { in: '2026-12-04', out: '2026-12-06' });
    expect(next.map((r) => [r.in, r.out])).toEqual([['2026-12-01', '2026-12-04'], ['2026-12-06', '2026-12-10']]);
  });

  it('adds rules that pass validation and the stored-shape check', () => {
    const next = applyRuleAction([], 'L1', 'price', { in: '2026-12-01', out: '2026-12-05', rate: 180, season: 'Peak', yearly: true });
    expect(isRuleArray(next)).toBe(true);
    expect(next[0]).toMatchObject({ kind: 'rate', rate: 180, season: 'Peak', yearly: true });
    expect(validateRuleInput({ kind: 'rate', in: '2026-12-01', out: '2026-12-05', rate: 0 })).toMatch(/price/);
    expect(validateRuleInput({ kind: 'minstay', in: '2026-12-05', out: '2026-12-01', minNights: 2 })).toMatch(/after/);
    expect(validateRuleInput({ kind: 'minstay', in: '2026-12-01', out: '2026-12-05', minNights: 2.5 })).toMatch(/whole number/);
    expect(validateRuleInput({ kind: 'block', in: '2026-12-01', out: '2026-12-05' })).toBe('');
  });

  it('lists blocked ranges ahead, expanding yearly blocks', () => {
    const rules = [rule({ kind: 'block', in: '2026-12-24', out: '2026-12-27', season: 'Family', yearly: true })];
    const ranges = blockedRanges(listing, rules, { from: '2026-11-20', horizonDays: 800 });
    expect(ranges.map((r) => r.in)).toEqual(['2026-12-24', '2027-12-24', '2028-12-24']);
    expect(nightsBetween('2026-12-24', '2026-12-27')).toBe(3);
  });

  it('prices a stay in the listing’s currency and accepts naira rates above 100,000', () => {
    const naira = { id: 'N1', rate: 250000, cleaningFee: 15000, currency: 'NGN' };
    const quote = priceStay(naira, '2030-01-01', '2030-01-04', []);
    expect(quote).toMatchObject({ currency: 'NGN', subtotal: 750000, cleaningFee: 15000, total: 765000 });
    expect(priceStay({ id: 'U1', rate: 100 }, '2030-01-01', '2030-01-02', []).currency).toBe('USD');
    expect(validateRuleInput({ kind: 'rate', in: '2030-01-01', out: '2030-01-05', rate: 250000, currency: 'NGN' })).toBe('');
    expect(validateRuleInput({ kind: 'rate', in: '2030-01-01', out: '2030-01-05', rate: 250000, currency: 'USD' })).toMatch(/\$1 and \$100,000/);
    expect(validateRuleInput({ kind: 'rate', in: '2030-01-01', out: '2030-01-05', rate: 99999999, currency: 'NGN' })).toMatch(/₦1 and ₦50,000,000/);
  });
});
