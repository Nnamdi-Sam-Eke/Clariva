import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT, checkAmount, currencyOf, formatMoney, formatRate, formatTotals, listingCurrency, readCurrency,
  reservationCurrency, sumByCurrency,
} from './money';

describe('money', () => {
  it('formats amounts with the right symbol and separators', () => {
    expect(formatMoney(125000, 'NGN')).toBe('₦125,000');
    expect(formatMoney(50, 'USD')).toBe('$50');
    expect(formatMoney(0, 'NGN')).toBe('₦0');
    expect(formatMoney('abc', 'USD')).toBe('$0');
    expect(formatMoney(-2500, 'NGN')).toBe('-₦2,500');
    expect(formatMoney(1234.5, 'USD')).toBe('$1,234.5');
  });

  it('counts anything without a valid currency as dollars, so older listings do not change', () => {
    expect(currencyOf(undefined)).toBe('USD');
    expect(currencyOf('EUR')).toBe('USD');
    expect(currencyOf('NGN')).toBe('NGN');
    expect(listingCurrency({ rate: 220 })).toBe('USD');
    expect(listingCurrency({ currency: 'NGN' })).toBe('NGN');
    expect(formatRate({ rate: 220 })).toBe('$220');
    expect(formatRate({ rate: 50000, currency: 'NGN' })).toBe('₦50,000');
  });

  it('gives a booking its own currency, then its listing’s, then dollars', () => {
    expect(reservationCurrency({ currency: 'NGN' }, { currency: 'USD' })).toBe('NGN');
    expect(reservationCurrency({}, { currency: 'NGN' })).toBe('NGN');
    expect(reservationCurrency({}, undefined)).toBe('USD');
  });

  it('sums per currency and never mixes them', () => {
    const items = [
      { amount: 100000, currency: 'NGN' },
      { amount: 25000, currency: 'NGN' },
      { amount: 50, currency: 'USD' },
      { amount: 30 },
      { amount: 'oops', currency: 'NGN' },
    ];
    const totals = sumByCurrency(items, (item) => item.amount, (item) => item.currency);
    expect(totals).toEqual({ NGN: 125000, USD: 80 });
    expect(formatTotals({ NGN: 125000, USD: 50 })).toBe('₦125,000 + $50');
    expect(formatTotals({ USD: 50 })).toBe('$50');
    expect(formatTotals({ NGN: 9000 })).toBe('₦9,000');
  });

  it('shows an empty total as zero in the given currency', () => {
    expect(formatTotals({})).toBe('$0');
    expect(formatTotals({}, 'NGN')).toBe('₦0');
  });

  it('allows naira prices far above the old 100,000 limit and still rejects nonsense', () => {
    expect(checkAmount(50000, 'NGN')).toBe('');
    expect(checkAmount(250000, 'NGN')).toBe('');
    expect(checkAmount(MAX_AMOUNT.NGN, 'NGN')).toBe('');
    expect(checkAmount(MAX_AMOUNT.NGN + 1, 'NGN')).toMatch(/between ₦1 and ₦50,000,000/);
    expect(checkAmount(100000, 'USD')).toBe('');
    expect(checkAmount(100001, 'USD')).toMatch(/between \$1 and \$100,000/);
    expect(checkAmount(0, 'NGN')).not.toBe('');
    expect(checkAmount('', 'NGN')).not.toBe('');
    expect(checkAmount('x', 'USD')).not.toBe('');
    expect(checkAmount(0, 'USD', { label: 'cleaning fee', min: 0 })).toBe('');
  });

  it('reads currency names from imports', () => {
    expect(readCurrency('NGN')).toBe('NGN');
    expect(readCurrency(' naira ')).toBe('NGN');
    expect(readCurrency('₦')).toBe('NGN');
    expect(readCurrency('usd')).toBe('USD');
    expect(readCurrency('$')).toBe('USD');
    expect(readCurrency('')).toBe('');
    expect(readCurrency(undefined)).toBe('');
    expect(readCurrency('euro')).toBeNull();
  });
});
