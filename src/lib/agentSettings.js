import { readBookingSettings } from './policies';
import {
  LEGACY_CURRENCY, NEW_LISTING_CURRENCY, NEW_LISTING_RATE, checkAmount, isCurrency,
} from './money';

export const isSettingsMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.values(value).every((entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry));

/** Validates the defaults an agent wants on every new listing. Returns { value } or { error }. */
export function readListingDefaults({ rate, cleaningFee, minNights, cancellationPolicy, instantBook, currency }) {
  const code = currency === '' || currency === undefined ? NEW_LISTING_CURRENCY : currency;
  if (!isCurrency(code)) return { error: 'Choose naira or US dollars as the default currency.' };
  const booking = readBookingSettings({ cleaningFee, minNights, cancellationPolicy, instantBook, currency: code });
  if (booking.error) return booking;
  const nightly = rate === '' || rate === undefined ? NEW_LISTING_RATE : Number(rate);
  const problem = checkAmount(nightly, code, { label: 'default nightly price' });
  if (problem) return { error: problem };
  return { value: { rate: nightly, currency: code, ...booking.value } };
}

/** What a brand-new listing starts with for this agent. */
export function newListingDefaults(settings, agentId) {
  const saved = settings?.[agentId]?.listingDefaults;
  // Defaults saved before currencies existed were dollar prices.
  return saved ? { ...saved, currency: isCurrency(saved.currency) ? saved.currency : LEGACY_CURRENCY } : {};
}

/** Validates the professional fields an agent can add to their public profile. */
export function readProfessionalFields({ headline = '', serviceAreas = '', languages = '', yearsExperience = '' }) {
  const years = yearsExperience === '' ? null : Number(yearsExperience);
  if (years !== null && (!Number.isInteger(years) || years < 0 || years > 60)) return { error: 'Years of experience must be a whole number from 0 to 60.' };
  const value = {
    headline: String(headline).trim().slice(0, 100),
    serviceAreas: String(serviceAreas).trim().slice(0, 200),
    languages: String(languages).trim().slice(0, 100),
    yearsExperience: years,
  };
  return { value };
}

/** Everything an agent manages, as a plain object they can download. */
export function buildAgentExport({ agent, listings, reservations, dayRules, reviews, now = new Date().toISOString() }) {
  const mine = listings.filter((listing) => listing.agentId === agent.id);
  const ids = new Set(mine.map((listing) => listing.id));
  return {
    exportedAt: now,
    agent: { id: agent.id, name: agent.name },
    listings: mine.map(({ guestGuide, ...listing }) => listing),
    reservations: reservations.filter((reservation) => ids.has(reservation.listing)),
    dayRules: dayRules.filter((rule) => ids.has(rule.listing)),
    ownerReviews: reviews.filter((review) => review.agentId === agent.id),
  };
}
