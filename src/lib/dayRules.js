/**
 * Day-level calendar rules for a listing. Pure functions only, so the same logic can later move
 * to Cloud Functions unchanged.
 *
 * A rule covers [in, out) — `out` is the first day NOT covered, like a stay's check-out.
 *   kind 'block'   → dates cannot be booked
 *   kind 'rate'    → nightly price override (`rate`)
 *   kind 'minstay' → minimum nights (`minNights`), judged by the check-in date, like Airbnb
 * A rule with a `season` name and `yearly: true` repeats every year (month/day based).
 */

import { checkAmount, formatMoney, listingCurrency } from './money';

const DAY_MS = 86400000;

export const RULE_KINDS = ['block', 'rate', 'minstay'];

export function fromISO(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, count) {
  const date = fromISO(iso);
  date.setDate(date.getDate() + count);
  return toISO(date);
}

export function nightsBetween(checkIn, checkOut) {
  return Math.round((fromISO(checkOut).getTime() - fromISO(checkIn).getTime()) / DAY_MS);
}

const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isRuleArray(value) {
  return Array.isArray(value) && value.every((rule) => (
    rule !== null
    && typeof rule === 'object'
    && typeof rule.id === 'string'
    && typeof rule.listing === 'string'
    && RULE_KINDS.includes(rule.kind)
    && typeof rule.in === 'string' && ISO_PATTERN.test(rule.in)
    && typeof rule.out === 'string' && ISO_PATTERN.test(rule.out)
    && (rule.kind !== 'rate' || Number.isFinite(rule.rate))
    && (rule.kind !== 'minstay' || Number.isInteger(rule.minNights))
  ));
}

/** Validates user input for a new rule. Returns an error message, or '' when valid. */
export function validateRuleInput({ kind, in: start, out: end, rate, minNights, season, currency }) {
  if (!RULE_KINDS.includes(kind)) return 'Choose what to do with these dates.';
  if (!start || !end || !ISO_PATTERN.test(start) || !ISO_PATTERN.test(end)) return 'Choose a start and end date.';
  if (start >= end) return 'The end date must be after the start date.';
  if (nightsBetween(start, end) > 800) return 'A single rule can cover at most 800 nights.';
  if (kind === 'rate') {
    const problem = checkAmount(rate, currency, { label: 'nightly price' });
    if (problem) return problem;
  }
  if (kind === 'minstay') {
    const value = Number(minNights);
    if (!Number.isInteger(value) || value < 1 || value > 90) return 'Minimum stay must be a whole number from 1 to 90 nights.';
  }
  if (season && String(season).length > 60) return 'Season names must be 60 characters or fewer.';
  return '';
}

/** The rule's [in, out) expressed in the year that contains `iso` (yearly rules), else as stored. */
function coversDay(rule, iso) {
  if (!rule.yearly) return iso >= rule.in && iso < rule.out;
  const year = Number(iso.slice(0, 4));
  const shift = year - Number(rule.in.slice(0, 4));
  for (const offset of [shift - 1, shift, shift + 1]) {
    const start = `${Number(rule.in.slice(0, 4)) + offset}${rule.in.slice(4)}`;
    const end = `${Number(rule.out.slice(0, 4)) + offset}${rule.out.slice(4)}`;
    if (iso >= start && iso < end) return true;
  }
  return false;
}

/** Specific, one-off rules beat seasonal ones; among equals the most recently made rule wins. */
function pickRule(candidates) {
  return [...candidates].sort((a, b) => (
    (a.season ? 0 : 1) - (b.season ? 0 : 1)
    || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  )).at(-1) || null;
}

/** What applies to one night of one listing. */
export function resolveDay(listing, iso, rules = []) {
  const forListing = rules.filter((rule) => rule.listing === listing.id && coversDay(rule, iso));
  const blockRule = pickRule(forListing.filter((rule) => rule.kind === 'block'));
  const rateRule = pickRule(forListing.filter((rule) => rule.kind === 'rate'));
  const minRule = pickRule(forListing.filter((rule) => rule.kind === 'minstay'));
  return {
    blocked: Boolean(blockRule),
    blockRule,
    rate: rateRule ? Number(rateRule.rate) : Number(listing.rate) || 0,
    rateRule,
    customRate: Boolean(rateRule),
    minNights: minRule ? minRule.minNights : (Number(listing.minNights) || 1),
    minRule,
  };
}

/** Block rules as plain [in, out) ranges for one listing, for the next `horizonDays` (yearly rules repeat). */
export function blockedRanges(listing, rules = [], { from, horizonDays = 800 } = {}) {
  const start = from || toISO(new Date());
  const end = addDays(start, horizonDays);
  const ranges = [];
  rules.filter((rule) => rule.listing === listing.id && rule.kind === 'block').forEach((rule) => {
    if (!rule.yearly) {
      if (rule.out > start && rule.in < end) ranges.push({ rule, in: rule.in, out: rule.out });
      return;
    }
    const first = Number(start.slice(0, 4)) - 1;
    for (let year = first; year <= first + Math.ceil(horizonDays / 365) + 2; year += 1) {
      const shift = year - Number(rule.in.slice(0, 4));
      const ruleIn = `${year}${rule.in.slice(4)}`;
      const ruleOut = `${Number(rule.out.slice(0, 4)) + shift}${rule.out.slice(4)}`;
      if (ruleOut > start && ruleIn < end) ranges.push({ rule, in: ruleIn, out: ruleOut });
    }
  });
  return ranges;
}

/** Every blocked night inside [checkIn, checkOut). */
export function blockedNights(listing, checkIn, checkOut, rules = []) {
  const nights = [];
  for (let iso = checkIn; iso < checkOut; iso = addDays(iso, 1)) {
    if (resolveDay(listing, iso, rules).blocked) nights.push(iso);
  }
  return nights;
}

/**
 * Nightly rates for a stay plus the totals the booking screen shows. With `markupPercent` (a partner
 * agent's markup) each night is sold at the owner's rate plus that percentage, rounded to whole units of the listing's currency;
 * the cleaning fee is never marked up.
 */
export function priceStay(listing, checkIn, checkOut, rules = [], { markupPercent = 0 } = {}) {
  const nights = [];
  for (let iso = checkIn; iso < checkOut; iso = addDays(iso, 1)) {
    const day = resolveDay(listing, iso, rules);
    const rate = markupPercent ? Math.round(day.rate * (1 + markupPercent / 100)) : day.rate;
    nights.push({
      date: iso, rate, ownerRate: day.rate, custom: day.customRate,
    });
  }
  const subtotal = nights.reduce((sum, night) => sum + night.rate, 0);
  const ownerSubtotal = nights.reduce((sum, night) => sum + night.ownerRate, 0);
  const cleaningFee = Number(listing.cleaningFee) || 0;
  const groups = [];
  nights.forEach((night) => {
    const last = groups.at(-1);
    if (last && last.rate === night.rate) last.count += 1;
    else groups.push({ rate: night.rate, count: 1 });
  });
  return {
    nights, groups, subtotal, ownerSubtotal, cleaningFee, total: subtotal + cleaningFee, count: nights.length,
    currency: listingCurrency(listing),
  };
}

/**
 * Why a booking attempt breaks the rules, or ''. Block rules apply to everyone; the minimum stay
 * applies only to guests (`enforceMinStay`) — an owner can still hold a single night for themselves.
 */
export function checkStayRules(listing, checkIn, checkOut, rules = [], { enforceMinStay = true } = {}) {
  const blocked = blockedNights(listing, checkIn, checkOut, rules);
  if (blocked.length) return `${blocked.length === 1 ? 'One of those nights is' : `${blocked.length} of those nights are`} not available for booking.`;
  if (enforceMinStay) {
    const { minNights } = resolveDay(listing, checkIn, rules);
    if (nightsBetween(checkIn, checkOut) < minNights) {
      return `This property needs a minimum stay of ${minNights} night${minNights === 1 ? '' : 's'} when checking in on that date.`;
    }
  }
  return '';
}

/** One-line description of a rule for lists. */
export function describeRule(rule, currency) {
  const span = `${rule.in} → ${rule.out}`;
  const what = rule.kind === 'block'
    ? 'Blocked'
    : rule.kind === 'rate' ? `${formatMoney(rule.rate, currency)} / night` : `${rule.minNights}-night minimum`;
  const name = rule.season ? `${rule.season} · ` : rule.source === 'ics' ? 'Imported · ' : '';
  return `${name}${what} · ${span}${rule.yearly ? ' · every year' : ''}`;
}

/**
 * Applies an action to a date range for one listing and returns the next rules array.
 * 'unblock' and 'reset' trim or split existing rules so only the chosen dates are affected.
 */
export function applyRuleAction(rules, listingId, action, { in: start, out: end, rate, minNights, season, yearly = false, note = '' }, now = new Date().toISOString()) {
  const clearKinds = { unblock: ['block'], 'reset-rate': ['rate'], 'reset-minstay': ['minstay'], reset: RULE_KINDS };
  if (clearKinds[action]) {
    const kinds = clearKinds[action];
    const next = [];
    rules.forEach((rule) => {
      if (rule.listing !== listingId || !kinds.includes(rule.kind) || rule.yearly) {
        next.push(rule);
        return;
      }
      if (rule.out <= start || rule.in >= end) {
        next.push(rule);
        return;
      }
      if (rule.in < start) next.push({ ...rule, id: `${rule.id}a`, out: start });
      if (rule.out > end) next.push({ ...rule, id: `${rule.id}b`, in: end });
    });
    return next;
  }
  const kind = action === 'price' ? 'rate' : action === 'minstay' ? 'minstay' : 'block';
  const stamp = Date.parse(now) || Date.now();
  const rule = {
    id: `DAY-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
    listing: listingId,
    kind,
    in: start,
    out: end,
    createdAt: now,
  };
  if (kind === 'rate') rule.rate = Number(rate);
  if (kind === 'minstay') rule.minNights = Number(minNights);
  if (season) rule.season = String(season).trim();
  if (season && yearly) rule.yearly = true;
  if (note) rule.note = String(note).trim().slice(0, 140);
  return [...rules, rule];
}
