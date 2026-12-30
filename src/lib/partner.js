import { priceStay } from './dayRules';

/**
 * Partner agents. An owner opens a listing to partner agents and caps the markup they may add.
 * An agent asks to offer it; the owner approves; the agent picks a markup up to the cap and guests
 * then see the listing under that agent at the marked-up price. The managing agent still decides
 * bookings. The owner's own rates, seasons and blocked dates always apply underneath the markup.
 * Pure functions only.
 */

export const MAX_MARKUP = 100;
export const DEFAULT_MAX_MARKUP = 20;
export const STATUSES = ['pending', 'active', 'paused', 'declined', 'revoked', 'ended'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isOfferArray = (value) => Array.isArray(value) && value.every((offer) => (
  isObject(offer)
  && typeof offer.id === 'string' && typeof offer.listingId === 'string'
  && typeof offer.ownerId === 'string' && typeof offer.agentId === 'string'
  && STATUSES.includes(offer.status)
  && Number.isInteger(offer.maxMarkup) && offer.maxMarkup >= 0 && offer.maxMarkup <= MAX_MARKUP
  && (offer.markupPercent === null || Number.isInteger(offer.markupPercent))
  && typeof offer.createdAt === 'string'
));

/** An offer guests can see and book: approved, not paused, and with a markup chosen. */
export const isLive = (offer) => offer.status === 'active' && Number.isInteger(offer.markupPercent);

const isOpen = (offer) => ['pending', 'active', 'paused'].includes(offer.status);

/** Validates the owner's partner settings for a listing. Returns { value } or { error }. */
export function readPartnerSettings({ partnerOpen, partnerMaxMarkup }) {
  if (!partnerOpen) return { value: { partnerOpen: false, partnerMaxMarkup: Number.isInteger(Number(partnerMaxMarkup)) ? Number(partnerMaxMarkup) : DEFAULT_MAX_MARKUP } };
  const raw = partnerMaxMarkup === '' || partnerMaxMarkup === undefined || partnerMaxMarkup === null ? DEFAULT_MAX_MARKUP : Number(partnerMaxMarkup);
  if (!Number.isInteger(raw) || raw < 0 || raw > MAX_MARKUP) return { error: `The maximum partner markup must be a whole number from 0 to ${MAX_MARKUP}.` };
  return { value: { partnerOpen: true, partnerMaxMarkup: raw } };
}

export const sellRate = (ownerRate, percent) => (percent ? Math.round(ownerRate * (1 + percent / 100)) : ownerRate);

/** An agent asks to offer an owner's listing. Returns { offers, offer } or { error }. */
export function requestOffer(offers, { listing, agentId }, now = new Date().toISOString()) {
  if (!listing || !listing.ownerId) return { error: 'Only owner properties can be offered by partner agents.' };
  if (!listing.partnerOpen) return { error: 'The owner has not opened this property to partner agents.' };
  if (listing.agentId === agentId) return { error: 'You already manage this property.' };
  if (offers.some((offer) => offer.listingId === listing.id && offer.agentId === agentId && isOpen(offer))) {
    return { error: 'You already have a request or partnership for this property.' };
  }
  const offer = {
    id: `PO-${(Date.parse(now) || Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    listingId: listing.id,
    ownerId: listing.ownerId,
    agentId,
    status: 'pending',
    maxMarkup: Number.isInteger(listing.partnerMaxMarkup) ? listing.partnerMaxMarkup : DEFAULT_MAX_MARKUP,
    markupPercent: null,
    createdAt: now,
  };
  return { offers: [...offers, offer], offer };
}

/** The listing's owner approves (optionally changing the cap) or declines a pending request. */
export function respondToOffer(offers, offerId, ownerId, { approve, maxMarkup }, now = new Date().toISOString()) {
  const offer = offers.find((item) => item.id === offerId);
  if (!offer || offer.ownerId !== ownerId) return { error: 'You can only answer requests for your own properties.' };
  if (offer.status !== 'pending') return { error: 'This request has already been answered.' };
  let cap = offer.maxMarkup;
  if (approve && maxMarkup !== undefined && maxMarkup !== '') {
    cap = Number(maxMarkup);
    if (!Number.isInteger(cap) || cap < 0 || cap > MAX_MARKUP) return { error: `The maximum markup must be a whole number from 0 to ${MAX_MARKUP}.` };
  }
  const next = { ...offer, status: approve ? 'active' : 'declined', maxMarkup: cap, respondedAt: now };
  return { offers: offers.map((item) => (item.id === offerId ? next : item)), offer: next };
}

/** The partner agent picks their markup, never above the owner's cap. */
export function setMarkup(offers, offerId, agentId, percent) {
  const offer = offers.find((item) => item.id === offerId);
  if (!offer || offer.agentId !== agentId) return { error: 'This is not your partnership.' };
  if (!['active', 'paused'].includes(offer.status)) return { error: 'The owner has not approved this partnership.' };
  const value = Number(percent);
  if (percent === '' || !Number.isInteger(value) || value < 0) return { error: 'Enter a whole number for your markup.' };
  if (value > offer.maxMarkup) return { error: `The owner allows up to ${offer.maxMarkup}%.` };
  const next = { ...offer, markupPercent: value };
  return { offers: offers.map((item) => (item.id === offerId ? next : item)), offer: next };
}

/**
 * Stops, pauses or resumes a partnership. The agent may pause, resume or end it; the owner may
 * revoke it at any time. Existing bookings keep the price they were made at.
 */
export function changeStatus(offers, offerId, actor, action) {
  const offer = offers.find((item) => item.id === offerId);
  if (!offer) return { error: 'Partnership not found.' };
  const isAgent = actor.role === 'agent' && offer.agentId === actor.id;
  const isOwner = actor.role === 'owner' && offer.ownerId === actor.id;
  if (!isAgent && !isOwner) return { error: 'You cannot change this partnership.' };
  let status = null;
  if (action === 'pause' && isAgent && offer.status === 'active') status = 'paused';
  if (action === 'resume' && isAgent && offer.status === 'paused') status = 'active';
  if (action === 'end' && isAgent && isOpen(offer)) status = 'ended';
  if (action === 'revoke' && isOwner && isOpen(offer)) status = 'revoked';
  if (!status) return { error: 'That change is not available right now.' };
  const next = { ...offer, status };
  return { offers: offers.map((item) => (item.id === offerId ? next : item)), offer: next };
}

/** The listing as a guest sees it through an offer: same property, partner's price, partner as lister. */
export function applyOffer(listing, offer) {
  return {
    ...listing,
    rate: sellRate(Number(listing.rate) || 0, offer.markupPercent || 0),
    offerId: offer.id,
    partnerAgentId: offer.agentId,
    markupPercent: offer.markupPercent || 0,
  };
}

/** Owner total, partner markup and guest total for a stay, from the owner's real nightly rates. */
export function partnerQuote(listing, offer, checkIn, checkOut, rules = []) {
  const quote = priceStay(listing, checkIn, checkOut, rules, { markupPercent: offer.markupPercent || 0 });
  const ownerTotal = quote.ownerSubtotal + quote.cleaningFee;
  return {
    quote,
    ownerTotal,
    markupTotal: quote.subtotal - quote.ownerSubtotal,
    guestTotal: quote.total,
  };
}

/** The record saved on a booking made through a partner offer. */
export function partnerSnapshot(listing, offer, checkIn, checkOut, rules = []) {
  const { ownerTotal, markupTotal, guestTotal } = partnerQuote(listing, offer, checkIn, checkOut, rules);
  return {
    offerId: offer.id, agentId: offer.agentId, markupPercent: offer.markupPercent || 0, ownerTotal, markupTotal, guestTotal,
  };
}
