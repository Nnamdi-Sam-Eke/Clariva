/**
 * Prices, blocked nights and minimum stays on the server.
 *
 * This is the same logic as src/lib/dayRules.js, written for Node, so a booking is judged by the server and
 * not by whatever the browser says. src/functionsPricing.test.js runs both on the same inputs and fails if
 * they ever disagree. Plain functions only: the callable functions in ../index.js do the reading and writing.
 */
const { PlanError } = require('./links');

const DAY_MS = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const RULE_KINDS = ['block', 'rate', 'minstay'];
const MAX_AMOUNT = { NGN: 50000000, USD: 100000 };
const MAX_RULES_PER_LISTING = 400;
const MAX_BLOCKS_PER_LISTING = 200;

const currencyOf = (value) => (value === 'NGN' || value === 'USD' ? value : 'USD');

const fromISO = (iso) => {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};
const toISO = (stamp) => new Date(stamp).toISOString().slice(0, 10);
const addDays = (iso, count) => toISO(fromISO(iso) + count * DAY_MS);
const nightsBetween = (checkIn, checkOut) => Math.round((fromISO(checkOut) - fromISO(checkIn)) / DAY_MS);
const validISO = (value) => typeof value === 'string' && ISO.test(value) && toISO(fromISO(value)) === value;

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

function resolveDay(listing, iso, rules = []) {
  const forListing = rules.filter((rule) => rule.listing === listing.id && coversDay(rule, iso));
  const blockRule = pickRule(forListing.filter((rule) => rule.kind === 'block'));
  const rateRule = pickRule(forListing.filter((rule) => rule.kind === 'rate'));
  const minRule = pickRule(forListing.filter((rule) => rule.kind === 'minstay'));
  return {
    blocked: Boolean(blockRule),
    rate: rateRule ? Number(rateRule.rate) : Number(listing.rate) || 0,
    minNights: minRule ? minRule.minNights : (Number(listing.minNights) || 1),
  };
}

function blockedNights(listing, checkIn, checkOut, rules = []) {
  const nights = [];
  for (let iso = checkIn; iso < checkOut; iso = addDays(iso, 1)) {
    if (resolveDay(listing, iso, rules).blocked) nights.push(iso);
  }
  return nights;
}

/** Nightly rates for a stay and the totals. `markupPercent` is a partner agent's markup (never on the cleaning fee). */
function priceStay(listing, checkIn, checkOut, rules = [], { markupPercent = 0 } = {}) {
  const nights = [];
  for (let iso = checkIn; iso < checkOut; iso = addDays(iso, 1)) {
    const day = resolveDay(listing, iso, rules);
    nights.push({ date: iso, rate: markupPercent ? Math.round(day.rate * (1 + markupPercent / 100)) : day.rate, ownerRate: day.rate });
  }
  const subtotal = nights.reduce((sum, night) => sum + night.rate, 0);
  const ownerSubtotal = nights.reduce((sum, night) => sum + night.ownerRate, 0);
  const cleaningFee = Number(listing.cleaningFee) || 0;
  return {
    nights, subtotal, ownerSubtotal, cleaningFee, total: subtotal + cleaningFee, count: nights.length, currency: currencyOf(listing.currency),
  };
}

/** Why a booking breaks the rules, or ''. Blocks apply to everyone; the minimum stay only to guests. */
function checkStayRules(listing, checkIn, checkOut, rules = [], { enforceMinStay = true } = {}) {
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

// ——— Booking ———

/** Does [checkIn, checkOut) touch any of these [in, out) ranges? */
const touches = (checkIn, checkOut, ranges) => ranges.some((range) => checkIn < range.out && checkOut > range.in);

/**
 * Decides a booking on its merits: day rules, maintenance, minimum stay. Throws a PlanError with a sentence
 * the person can act on, or returns the price record to save on the reservation.
 */
function planBooking({
  listing, rules = [], maintenance = [], checkIn, checkOut, isGuest,
}) {
  if (touches(checkIn, checkOut, maintenance)) {
    throw new PlanError('failed-precondition', 'Those dates overlap a booking or maintenance block. Choose another date range.');
  }
  const problem = checkStayRules(listing, checkIn, checkOut, rules, { enforceMinStay: isGuest });
  if (problem) throw new PlanError('failed-precondition', problem);
  const quote = priceStay(listing, checkIn, checkOut, rules);
  return {
    currency: quote.currency,
    quote: {
      currency: quote.currency, count: quote.count, subtotal: quote.subtotal, cleaningFee: quote.cleaningFee, total: quote.total,
    },
  };
}

// ——— Saving rules and maintenance blocks ———

const text = (value, max) => String(value).trim().slice(0, max);

/** A clean rule document, or a PlanError explaining what is wrong. */
function cleanRule(input, listing) {
  const bad = (message) => new PlanError('invalid-argument', message);
  if (!input || typeof input !== 'object') throw bad('A rule is not in the right format.');
  if (typeof input.id !== 'string' || !ID.test(input.id)) throw bad('A rule has an invalid id.');
  if (!RULE_KINDS.includes(input.kind)) throw bad('Choose what to do with these dates.');
  if (!validISO(input.in) || !validISO(input.out)) throw bad('Choose a start and end date.');
  if (input.in >= input.out) throw bad('The end date must be after the start date.');
  if (nightsBetween(input.in, input.out) > 800) throw bad('A single rule can cover at most 800 nights.');
  const rule = {
    id: input.id, listing: listing.id, kind: input.kind, in: input.in, out: input.out,
    createdAt: typeof input.createdAt === 'string' ? text(input.createdAt, 40) : new Date().toISOString(),
  };
  if (input.kind === 'rate') {
    const rate = Number(input.rate);
    const cap = MAX_AMOUNT[currencyOf(listing.currency)];
    if (!Number.isFinite(rate) || rate < 1 || rate > cap) throw bad(`Enter a nightly price between 1 and ${cap.toLocaleString('en-US')}.`);
    rule.rate = rate;
  }
  if (input.kind === 'minstay') {
    const nights = Number(input.minNights);
    if (!Number.isInteger(nights) || nights < 1 || nights > 90) throw bad('Minimum stay must be a whole number from 1 to 90 nights.');
    rule.minNights = nights;
  }
  if (input.season) {
    if (String(input.season).length > 60) throw bad('Season names must be 60 characters or fewer.');
    rule.season = text(input.season, 60);
    if (input.yearly === true) rule.yearly = true;
  }
  if (input.note) rule.note = text(input.note, 140);
  if (input.source === 'ics') {
    rule.source = 'ics';
    if (input.uid) rule.uid = text(input.uid, 200);
  }
  return rule;
}

/**
 * Turns "here are the rules to set and the ids to remove" into the writes to make, after checking every rule
 * and that nothing belongs to another listing. `existing` is every stored rule with one of those ids or for this
 * listing; `count` is how many rules this listing already has.
 */
function planSaveRules({
  listing, set = [], remove = [], existing = [], count = 0,
}) {
  if (!Array.isArray(set) || !Array.isArray(remove) || set.length > 100 || remove.length > 200) {
    throw new PlanError('invalid-argument', 'Too many changes at once.');
  }
  const byId = new Map(existing.map((rule) => [rule.id, rule]));
  const upserts = set.map((input) => {
    const rule = cleanRule(input, listing);
    const stored = byId.get(rule.id);
    if (stored && stored.listing !== listing.id) throw new PlanError('permission-denied', 'That rule belongs to another property.');
    return rule;
  });
  const removals = [];
  remove.forEach((id) => {
    if (typeof id !== 'string' || !ID.test(id)) throw new PlanError('invalid-argument', 'A rule has an invalid id.');
    const stored = byId.get(id);
    if (!stored) return;
    if (stored.listing !== listing.id) throw new PlanError('permission-denied', 'That rule belongs to another property.');
    removals.push(id);
  });
  const added = upserts.filter((rule) => !byId.has(rule.id)).length;
  if (count + added - removals.length > MAX_RULES_PER_LISTING) {
    throw new PlanError('resource-exhausted', `A property can have at most ${MAX_RULES_PER_LISTING} date rules.`);
  }
  return { upserts, removals };
}

function cleanBlock(input, listing, actor, now) {
  const bad = (message) => new PlanError('invalid-argument', message);
  if (!input || typeof input !== 'object') throw bad('A maintenance block is not in the right format.');
  if (typeof input.id !== 'string' || !ID.test(input.id)) throw bad('A maintenance block has an invalid id.');
  if (!validISO(input.in) || !validISO(input.out) || input.in >= input.out) throw bad('Choose a start and end date.');
  if (nightsBetween(input.in, input.out) > 366) throw bad('A maintenance block can cover at most a year.');
  return {
    id: input.id,
    listing: listing.id,
    in: input.in,
    out: input.out,
    reason: text(input.reason || 'Maintenance', 100) || 'Maintenance',
    actorRole: actor.role,
    actorId: actor.profileId,
    createdAt: typeof input.createdAt === 'string' ? text(input.createdAt, 40) : now,
  };
}

/** As planSaveRules, for maintenance blocks. A new block may not land on a pending or confirmed stay. */
function planSaveBlocks({
  actor, listing, set = [], remove = [], existing = [], count = 0, stays = [], now,
}) {
  if (!Array.isArray(set) || !Array.isArray(remove) || set.length > 50 || remove.length > 100) {
    throw new PlanError('invalid-argument', 'Too many changes at once.');
  }
  const byId = new Map(existing.map((block) => [block.id, block]));
  const upserts = set.map((input) => {
    const block = cleanBlock(input, listing, actor, now);
    const stored = byId.get(block.id);
    if (stored && stored.listing !== listing.id) throw new PlanError('permission-denied', 'That block belongs to another property.');
    if (!stored && touches(block.in, block.out, stays)) {
      throw new PlanError('failed-precondition', 'Those dates overlap a booking or maintenance block. Choose another date range.');
    }
    return stored ? { ...block, actorRole: stored.actorRole, actorId: stored.actorId, createdAt: stored.createdAt } : block;
  });
  const removals = [];
  remove.forEach((id) => {
    if (typeof id !== 'string' || !ID.test(id)) throw new PlanError('invalid-argument', 'A maintenance block has an invalid id.');
    const stored = byId.get(id);
    if (!stored) return;
    if (stored.listing !== listing.id) throw new PlanError('permission-denied', 'That block belongs to another property.');
    removals.push(id);
  });
  const added = upserts.filter((block) => !byId.has(block.id)).length;
  if (count + added - removals.length > MAX_BLOCKS_PER_LISTING) {
    throw new PlanError('resource-exhausted', `A property can have at most ${MAX_BLOCKS_PER_LISTING} maintenance blocks.`);
  }
  return { upserts, removals };
}

// ——— What each kind of person may see ———

/** The rules a guest needs to see prices and blocked nights, without the private notes. */
const publicRule = (rule) => {
  const { note, source, uid, ...rest } = rule;
  return rest;
};

/**
 * One listing's calendar for one person. Managers get everything; anyone else gets prices, blocked nights and
 * the dates already taken (stays and maintenance), never who booked or why a night was blocked.
 */
function calendarFor({
  canManage, rules = [], maintenance = [], stays = [],
}) {
  const reserved = [...stays, ...maintenance].map((range) => ({ in: range.in, out: range.out }));
  if (canManage) return { manage: true, rules, maintenance, reserved };
  return {
    manage: false, rules: rules.map(publicRule), maintenance: [], reserved,
  };
}

module.exports = {
  MAX_AMOUNT,
  MAX_RULES_PER_LISTING,
  addDays,
  blockedNights,
  calendarFor,
  checkStayRules,
  nightsBetween,
  planBooking,
  planSaveBlocks,
  planSaveRules,
  priceStay,
  publicRule,
  resolveDay,
  touches,
};
