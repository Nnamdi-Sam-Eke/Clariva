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
export function readBookingSettings({ cleaningFee, minNights, cancellationPolicy, instantBook }) {
  const fee = cleaningFee === '' || cleaningFee === undefined ? 0 : Number(cleaningFee);
  if (!Number.isFinite(fee) || fee < 0 || fee > 100000) return { error: 'Cleaning fee must be 0 or more.' };
  const nights = minNights === '' || minNights === undefined ? 1 : Number(minNights);
  if (!Number.isInteger(nights) || nights < 1 || nights > 90) return { error: 'Minimum stay must be a whole number from 1 to 90 nights.' };
  const policy = CANCELLATION_POLICIES[cancellationPolicy] ? cancellationPolicy : 'flexible';
  return { value: { cleaningFee: fee, minNights: nights, cancellationPolicy: policy, instantBook: Boolean(instantBook) } };
}
