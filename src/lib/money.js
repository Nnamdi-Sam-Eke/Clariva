/**
 * Money. Every listing has a currency (NGN or USD). Amounts are never converted and totals are never
 * mixed: they are summed per currency and shown side by side, e.g. "₦125,000 + $50".
 * Pure functions only.
 */

export const CURRENCIES = {
  NGN: { code: 'NGN', symbol: '₦', name: 'Naira', label: 'Naira (₦)' },
  USD: { code: 'USD', symbol: '$', name: 'US dollar', label: 'US dollar ($)' },
};

export const CURRENCY_CODES = Object.keys(CURRENCIES);

/** Listings saved before currencies existed have none; they count as dollars so nothing saved changes. */
export const LEGACY_CURRENCY = 'USD';
/** What a brand-new listing starts with. */
export const NEW_LISTING_CURRENCY = 'NGN';
export const NEW_LISTING_RATE = 50000;

/** Highest nightly price or fee accepted, per currency. */
export const MAX_AMOUNT = { NGN: 50000000, USD: 100000 };

export const isCurrency = (value) => typeof value === 'string' && Object.prototype.hasOwnProperty.call(CURRENCIES, value);

/** A valid code, or the legacy dollar default. */
export const currencyOf = (value) => (isCurrency(value) ? value : LEGACY_CURRENCY);

/** The currency a listing is priced in. */
export const listingCurrency = (listing) => currencyOf(listing?.currency);

/** The currency a booking was made in: its own, else its listing's, else dollars. */
export const reservationCurrency = (reservation, listing) => currencyOf(reservation?.currency || listing?.currency);

export const symbolOf = (currency) => CURRENCIES[currencyOf(currency)].symbol;

/** "₦125,000" or "$50". Whole units; amounts that are not numbers show as zero. */
export function formatMoney(amount, currency) {
  const value = Number(amount);
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}${symbolOf(currency)}${Math.abs(safe).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

/** Sums items per currency: { NGN: 125000, USD: 50 }. Currencies with nothing to add are left out. */
export function sumByCurrency(items, amountOf, currencyFor) {
  const totals = {};
  (items || []).forEach((item) => {
    const amount = Number(amountOf(item));
    if (!Number.isFinite(amount)) return;
    const code = currencyOf(currencyFor(item));
    totals[code] = (totals[code] || 0) + amount;
  });
  return totals;
}

/** "₦125,000 + $50", naira first. An empty total shows zero in `fallback`. */
export function formatTotals(totals, fallback = LEGACY_CURRENCY) {
  const parts = CURRENCY_CODES
    .filter((code) => Object.prototype.hasOwnProperty.call(totals || {}, code))
    .map((code) => formatMoney(totals[code], code));
  return parts.length ? parts.join(' + ') : formatMoney(0, fallback);
}

/** Validates a nightly price or fee for a currency. Returns an error message, or '' when valid. */
export function checkAmount(value, currency, { label = 'nightly price', min = 1 } = {}) {
  const amount = Number(value);
  const code = currencyOf(currency);
  if (value === '' || value === null || value === undefined || !Number.isFinite(amount) || amount < min || amount > MAX_AMOUNT[code]) {
    return `Enter a ${label} between ${formatMoney(min, code)} and ${formatMoney(MAX_AMOUNT[code], code)}.`;
  }
  return '';
}

/** The price tag guests see: "₦50,000". */
export const formatRate = (listing) => formatMoney(listing?.rate, listingCurrency(listing));

/** Understands "NGN", "naira", "₦", "USD", "dollar", "$". Returns a code, '' when blank, or null when unknown. */
export function readCurrency(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  if (['ngn', 'naira', '₦', 'n'].includes(text)) return 'NGN';
  if (['usd', 'dollar', 'dollars', 'us dollar', '$'].includes(text)) return 'USD';
  return null;
}
