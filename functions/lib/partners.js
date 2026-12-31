/**
 * Partner agent decisions and pricing on the server.
 *
 * Mirrors src/lib/partner.js for Node so Cloud Functions enforce the same rules and error messages.
 * src/functionsPartners.test.js runs both modules side by side to keep them in sync.
 */
const { PlanError } = require('./links');
const pricing = require('./pricing');

const MAX_MARKUP = 100;
const DEFAULT_MAX_MARKUP = 20;
const STATUSES = ['pending', 'active', 'paused', 'declined', 'revoked', 'ended'];

const isOpen = (offer) => Boolean(offer && ['pending', 'active', 'paused'].includes(offer.status));
const isLive = (offer) => Boolean(offer && offer.status === 'active' && Number.isInteger(offer.markupPercent));
const isAgentRole = (role) => role === 'agent' || role === 'subagent';

function planRequest({ actor, listing, existingOffers = [], now }) {
  if (!actor || !isAgentRole(actor.role)) {
    throw new PlanError('permission-denied', 'Only agents can ask to offer a property.');
  }
  if (!listing || !listing.ownerId) {
    throw new PlanError('failed-precondition', 'Only owner properties can be offered by partner agents.');
  }
  if (!listing.partnerOpen) {
    throw new PlanError('failed-precondition', 'The owner has not opened this property to partner agents.');
  }
  if (listing.agentId === actor.profileId) {
    throw new PlanError('failed-precondition', 'You already manage this property.');
  }
  if (existingOffers.some((offer) => (
    offer && offer.listingId === listing.id && offer.agentId === actor.profileId && isOpen(offer)
  ))) {
    throw new PlanError('already-exists', 'You already have a request or partnership for this property.');
  }
  return {
    listingId: listing.id,
    ownerId: listing.ownerId,
    agentId: actor.profileId,
    status: 'pending',
    maxMarkup: Number.isInteger(listing.partnerMaxMarkup) ? listing.partnerMaxMarkup : DEFAULT_MAX_MARKUP,
    markupPercent: null,
    createdAt: now,
  };
}

function planAnswer({ actor, offer, approve, maxMarkup, now }) {
  if (!offer) {
    throw new PlanError('not-found', 'Partnership request not found.');
  }
  if (!actor || actor.role !== 'owner' || offer.ownerId !== actor.profileId) {
    throw new PlanError('permission-denied', 'You can only answer requests for your own properties.');
  }
  if (typeof approve !== 'boolean') {
    throw new PlanError('invalid-argument', 'Choose whether to approve or decline.');
  }
  if (offer.status !== 'pending') {
    throw new PlanError('failed-precondition', 'This request has already been answered.');
  }
  let cap = offer.maxMarkup;
  if (approve && maxMarkup !== undefined && maxMarkup !== '') {
    cap = Number(maxMarkup);
    if (!Number.isInteger(cap) || cap < 0 || cap > MAX_MARKUP) {
      throw new PlanError('invalid-argument', `The maximum markup must be a whole number from 0 to ${MAX_MARKUP}.`);
    }
  }
  return {
    status: approve ? 'active' : 'declined',
    maxMarkup: cap,
    respondedAt: now,
  };
}

function planMarkup({ actor, offer, percent }) {
  if (!offer || !actor || !isAgentRole(actor.role) || offer.agentId !== actor.profileId) {
    throw new PlanError('permission-denied', 'This is not your partnership.');
  }
  if (!['active', 'paused'].includes(offer.status)) {
    throw new PlanError('failed-precondition', 'The owner has not approved this partnership.');
  }
  const value = Number(percent);
  if (percent === '' || percent === null || percent === undefined || !Number.isInteger(value) || value < 0) {
    throw new PlanError('invalid-argument', 'Enter a whole number for your markup.');
  }
  if (value > offer.maxMarkup) {
    throw new PlanError('invalid-argument', `The owner allows up to ${offer.maxMarkup}%.`);
  }
  return { markupPercent: value };
}

function planChange({ actor, offer, action }) {
  if (!offer) {
    throw new PlanError('not-found', 'Partnership not found.');
  }
  const isAgent = Boolean(actor && isAgentRole(actor.role) && offer.agentId === actor.profileId);
  const isOwner = Boolean(actor && actor.role === 'owner' && offer.ownerId === actor.profileId);
  if (!isAgent && !isOwner) {
    throw new PlanError('permission-denied', 'You cannot change this partnership.');
  }
  let status = null;
  if (action === 'pause' && isAgent && offer.status === 'active') status = 'paused';
  if (action === 'resume' && isAgent && offer.status === 'paused') status = 'active';
  if (action === 'end' && isAgent && isOpen(offer)) status = 'ended';
  if (action === 'revoke' && isOwner && isOpen(offer)) status = 'revoked';
  if (!status) {
    throw new PlanError('failed-precondition', 'That change is not available right now.');
  }
  return { status };
}

function planPartnerBooking({ listing, offer, rules = [], checkIn, checkOut }) {
  if (!listing || listing.published === false || !listing.agentId || !listing.partnerOpen) {
    throw new PlanError('failed-precondition', 'This partner offer is no longer available.');
  }
  if (!offer || !isLive(offer) || offer.listingId !== listing.id || offer.ownerId !== listing.ownerId) {
    throw new PlanError('failed-precondition', 'This partner offer is no longer available.');
  }
  const quote = pricing.priceStay(listing, checkIn, checkOut, rules, { markupPercent: offer.markupPercent || 0 });
  const ownerTotal = quote.ownerSubtotal + quote.cleaningFee;
  return {
    partner: {
      offerId: offer.id,
      agentId: offer.agentId,
      markupPercent: offer.markupPercent || 0,
      ownerTotal,
      markupTotal: quote.subtotal - quote.ownerSubtotal,
      guestTotal: quote.total,
    },
    quote: {
      currency: quote.currency,
      count: quote.count,
      subtotal: quote.subtotal,
      cleaningFee: quote.cleaningFee,
      total: quote.total,
    },
  };
}

module.exports = {
  DEFAULT_MAX_MARKUP,
  MAX_MARKUP,
  STATUSES,
  isLive,
  planAnswer,
  planChange,
  planMarkup,
  planPartnerBooking,
  planRequest,
};
