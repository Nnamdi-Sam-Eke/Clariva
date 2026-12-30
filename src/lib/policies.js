import { MAX_AMOUNT, currencyOf, formatMoney } from './money';
import { todayISO } from './today';

/** Cancellation policies a property can offer. Display-only: Clariva does not take payments. */
export const CANCELLATION_POLICIES = {
  flexible: { label: 'Flexible', summary: 'Free cancellation up to 24 hours before check-in.' },
  moderate: { label: 'Moderate', summary: 'Free cancellation up to 5 days before check-in.' },
  strict: { label: 'Strict', summary: 'Free cancellation within 48 hours of booking if check-in is at least 14 days away; after that, cancellations are not refunded.' },
};

export function policyFor(listing) {
  const key = CANCELLATION_POLICIES[listing?.cancellationPolicy] ? listing.cancellationPolicy : 'flexible';
  return { key, ...CANCELLATION_POLICIES[key] };
}

/** Reads and validates the booking-related listing settings from raw editor values. */
export function readBookingSettings({ cleaningFee, minNights, cancellationPolicy, instantBook, currency }) {
  const fee = cleaningFee === '' || cleaningFee === undefined ? 0 : Number(cleaningFee);
  if (!Number.isFinite(fee) || fee < 0 || fee > MAX_AMOUNT[currencyOf(currency)]) return { error: 'Cleaning fee must be 0 or more, and no more than ' + formatMoney(MAX_AMOUNT[currencyOf(currency)], currency) + '.' };
  const nights = minNights === '' || minNights === undefined ? 1 : Number(minNights);
  if (!Number.isInteger(nights) || nights < 1 || nights > 90) return { error: 'Minimum stay must be a whole number from 1 to 90 nights.' };
  const policy = CANCELLATION_POLICIES[cancellationPolicy] ? cancellationPolicy : 'flexible';
  return { value: { cleaningFee: fee, minNights: nights, cancellationPolicy: policy, instantBook: Boolean(instantBook) } };
}

const DAY_MS = 86400000;
const toDay = (value) => String(value).slice(0, 10);
const shift = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS);
  return date.toISOString().slice(0, 10);
};
const daysBetween = (from, to) => Math.round((Date.UTC(...to.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))) - Date.UTC(...from.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))))) / DAY_MS);

/**
 * Where a stay stands under its cancellation policy. Display only — there are no payments yet.
 *   status 'free'    → free cancellation until `freeUntil` (still open)
 *   status 'expired' → there was a free window and it has closed
 *   status 'none'    → no free window for this stay
 * `bookedAt` is when the guest booked; strict needs it (free for 48 hours, if check-in is 14+ days away).
 */
export function cancellationInfo(policyKey, checkIn, { bookedAt, now = todayISO() } = {}) {
  const policy = policyFor({ cancellationPolicy: policyKey });
  const stay = toDay(checkIn);
  const today = toDay(now);
  let freeUntil = null;
  if (policy.key === 'flexible') freeUntil = shift(stay, -1);
  else if (policy.key === 'moderate') freeUntil = shift(stay, -5);
  else if (bookedAt && daysBetween(toDay(bookedAt), stay) >= 14) freeUntil = shift(toDay(bookedAt), 2);
  if (!freeUntil) return { status: 'none', freeUntil: null, policy: policy.key };
  return { status: today <= freeUntil ? 'free' : 'expired', freeUntil, policy: policy.key };
}

/** One plain sentence for a guest. `fmt` turns an ISO date into display text. */
export function describeCancellation(info, fmt = (iso) => iso) {
  if (info.status === 'free') return `Free cancellation until ${fmt(info.freeUntil)}`;
  if (info.status === 'expired') return `Free cancellation ended on ${fmt(info.freeUntil)}`;
  return 'No free cancellation for this stay';
}
