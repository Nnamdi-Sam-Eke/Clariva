/**
 * Owner ↔ agent connections, hold requests and the "auto jobs" listing-change watcher.
 * Pure helpers only (no React, no storage) so the rules are easy to test and, later,
 * to move behind Firestore rules / Cloud Functions without rewriting the UI.
 */

import { formatMoney, listingCurrency } from '../lib/money';

export const AGENT_LINKS_KEY = 'clariva.agent-links.v1';
export const HOLD_REQUESTS_KEY = 'clariva.hold-requests.v1';

/**
 * What an agent can see beyond the listings they manage:
 *  'connected' → every listing of any owner they are connected to (the auto-jobs rule)
 *  'all'       → every listing in the system (the old behaviour)
 */
export const AGENT_LISTING_SCOPE = 'connected';

const isString = (value) => typeof value === 'string' && value.length > 0;

export function isLinkArray(value) {
  return Array.isArray(value) && value.every((link) => (
    link && isString(link.id) && isString(link.ownerId) && isString(link.agentId)
    && ['pending', 'active', 'declined', 'ended'].includes(link.status)
    && Array.isArray(link.listingIds)
  ));
}

export function isHoldArray(value) {
  return Array.isArray(value) && value.every((hold) => (
    hold && isString(hold.id) && isString(hold.listingId) && isString(hold.ownerId) && isString(hold.agentId)
    && isString(hold.in) && isString(hold.out)
    && ['pending', 'approved', 'declined', 'cancelled'].includes(hold.status)
  ));
}

/** Listings an agent manages directly. */
export function managedListings(agentId, listings) {
  return listings.filter((listing) => listing.agentId === agentId);
}

/** Owners an agent is connected to: an accepted request, or already managing one of their listings. */
export function connectedOwnerIds(agentId, { links = [], listings = [] }) {
  const owners = new Set();
  links.filter((link) => link.agentId === agentId && link.status === 'active').forEach((link) => owners.add(link.ownerId));
  managedListings(agentId, listings).forEach((listing) => { if (listing.ownerId) owners.add(listing.ownerId); });
  return [...owners];
}

/** Agents an owner is connected to (same two ways). */
export function connectedAgentIds(ownerId, { links = [], listings = [] }) {
  const agents = new Set();
  links.filter((link) => link.ownerId === ownerId && link.status === 'active').forEach((link) => agents.add(link.agentId));
  listings.filter((listing) => listing.ownerId === ownerId && listing.agentId).forEach((listing) => agents.add(listing.agentId));
  return [...agents];
}

export function isConnected(ownerId, agentId, context) {
  return connectedOwnerIds(agentId, context).includes(ownerId);
}

/** Every listing an agent can read. Managed ones are editable by the owner flow; the rest are read-only. */
export function visibleListingsForAgent(agentId, { listings = [], links = [], scope = AGENT_LISTING_SCOPE }) {
  if (scope === 'all') return listings;
  const owners = new Set(connectedOwnerIds(agentId, { links, listings }));
  return listings.filter((listing) => listing.agentId === agentId || (listing.ownerId && owners.has(listing.ownerId)));
}

export function pendingLinksForAgent(agentId, links) {
  return links.filter((link) => link.agentId === agentId && link.status === 'pending');
}

export function linksForOwner(ownerId, links) {
  return links.filter((link) => link.ownerId === ownerId);
}

export function pendingListingIds(ownerId, agentId, links) {
  return new Set(
    links.filter((link) => link.ownerId === ownerId && link.agentId === agentId && link.status === 'pending')
      .flatMap((link) => link.listingIds),
  );
}

export function buildLinkRequest({ ownerId, agentId, listingIds, message = '', now = new Date() }) {
  return {
    id: `LINK-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    ownerId,
    agentId,
    listingIds: [...new Set(listingIds)],
    status: 'pending',
    message: String(message || '').trim().slice(0, 500),
    requestedAt: now.toISOString(),
    respondedAt: null,
  };
}

export function buildHoldRequest({ listing, agentId, in: checkIn, out: checkOut, note = '', now = new Date() }) {
  return {
    id: `HOLD-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    listingId: listing.id,
    ownerId: listing.ownerId,
    agentId,
    in: checkIn,
    out: checkOut,
    note: String(note || '').trim().slice(0, 500),
    status: 'pending',
    createdAt: now.toISOString(),
    respondedAt: null,
    responseNote: '',
    reservationId: null,
  };
}

/** True when [in,out) overlaps a pending/confirmed stay or maintenance block on that listing. */
export function findDateConflict({ listingId, in: checkIn, out: checkOut, reservations = [], maintenanceBlocks = [], ignoreHoldId = null, holds = [] }) {
  const overlaps = (a, b) => checkIn < b && checkOut > a;
  const stay = reservations.find((item) => (
    item.listing === listingId && ['pending', 'confirmed'].includes(item.status) && overlaps(item.in, item.out)
  ));
  if (stay) return { kind: 'stay', record: stay };
  const block = maintenanceBlocks.find((item) => item.listing === listingId && overlaps(item.in, item.out));
  if (block) return { kind: 'maintenance', record: block };
  const hold = holds.find((item) => (
    item.id !== ignoreHoldId && item.listingId === listingId && item.status === 'pending' && overlaps(item.in, item.out)
  ));
  if (hold) return { kind: 'hold', record: hold };
  return null;
}

// ——— Auto jobs: what counts as a change worth telling a connected agent about ———

const money = (value, currency) => formatMoney(value, currency);
const GUIDE_LABELS = {
  checkIn: 'Check-in time',
  checkOut: 'Check-out time',
  wifiName: 'Wi-Fi name',
  wifiPassword: 'Wi-Fi password',
  instructions: 'Arrival instructions',
  houseRules: 'House rules',
  localTips: 'Local tips',
};
const SECRET_GUIDE_FIELDS = new Set(['wifiPassword']);
const LONG_GUIDE_FIELDS = new Set(['instructions', 'houseRules', 'localTips']);

/**
 * Compares two versions of a listing and returns readable change lines.
 * Secrets (Wi-Fi password) are reported as "updated", never copied into a notice.
 */
export function diffListing(before, after) {
  const changes = [];
  if (!before || !after) return changes;
  const push = (field, label, from, to, summary) => changes.push({ field, label, from, to, summary });

  if (before.name !== after.name) push('name', 'Name', before.name, after.name, `Renamed from “${before.name}” to “${after.name}”`);
  if (before.type !== after.type) push('type', 'Type', before.type, after.type, `Type changed: ${before.type} → ${after.type}`);
  if (Number(before.rate) !== Number(after.rate)) {
    push('rate', 'Nightly rate', before.rate, after.rate, `Nightly rate: ${money(before.rate, listingCurrency(before))} → ${money(after.rate, listingCurrency(after))}`);
  }
  if (listingCurrency(before) !== listingCurrency(after)) {
    push('currency', 'Currency', listingCurrency(before), listingCurrency(after), `Currency: ${listingCurrency(before)} → ${listingCurrency(after)}`);
  }
  if ((Number(before.cleaningFee) || 0) !== (Number(after.cleaningFee) || 0)) {
    push('cleaningFee', 'Cleaning fee', before.cleaningFee || 0, after.cleaningFee || 0, `Cleaning fee: ${money(before.cleaningFee || 0, listingCurrency(before))} → ${money(after.cleaningFee || 0, listingCurrency(after))}`);
  }
  if ((Number(before.minNights) || 1) !== (Number(after.minNights) || 1)) {
    push('minNights', 'Minimum stay', before.minNights || 1, after.minNights || 1, `Minimum stay: ${before.minNights || 1} → ${after.minNights || 1} nights`);
  }
  if ((before.cancellationPolicy || 'flexible') !== (after.cancellationPolicy || 'flexible')) {
    push('cancellationPolicy', 'Cancellation policy', before.cancellationPolicy || 'flexible', after.cancellationPolicy || 'flexible', `Cancellation policy: ${before.cancellationPolicy || 'flexible'} → ${after.cancellationPolicy || 'flexible'}`);
  }
  if (Boolean(before.instantBook) !== Boolean(after.instantBook)) {
    push('instantBook', 'Instant book', Boolean(before.instantBook), Boolean(after.instantBook), after.instantBook ? 'Instant book turned on' : 'Instant book turned off');
  }
  if (Boolean(before.published) !== Boolean(after.published) && before.published !== undefined) {
    push('published', 'Visibility', before.published, after.published, after.published ? 'Listing is now published to guests' : 'Listing was unpublished (hidden from guests)');
  }
  if ((before.agentId || '') !== (after.agentId || '')) {
    push('agentId', 'Managing agent', before.agentId, after.agentId, 'Managing agent changed');
  }

  const beforeAmenities = before.amenities || [];
  const afterAmenities = after.amenities || [];
  const added = afterAmenities.filter((item) => !beforeAmenities.includes(item));
  const removed = beforeAmenities.filter((item) => !afterAmenities.includes(item));
  if (added.length) push('amenities', 'Amenities', null, added, `Amenities added: ${added.slice(0, 4).join(', ')}${added.length > 4 ? ` +${added.length - 4} more` : ''}`);
  if (removed.length) push('amenities', 'Amenities', removed, null, `Amenities removed: ${removed.slice(0, 4).join(', ')}${removed.length > 4 ? ` +${removed.length - 4} more` : ''}`);

  const beforePhotos = (before.photos || []).filter((photo) => photo.type === 'image').length;
  const afterPhotos = (after.photos || []).filter((photo) => photo.type === 'image').length;
  if (beforePhotos !== afterPhotos) push('photos', 'Photos', beforePhotos, afterPhotos, `Photos: ${beforePhotos} → ${afterPhotos}`);

  const beforeGuide = before.guestGuide || {};
  const afterGuide = after.guestGuide || {};
  Object.keys(GUIDE_LABELS).forEach((key) => {
    const from = (beforeGuide[key] || '').trim();
    const to = (afterGuide[key] || '').trim();
    if (from === to) return;
    const label = GUIDE_LABELS[key];
    if (SECRET_GUIDE_FIELDS.has(key)) push(`guide.${key}`, label, null, null, `${label} updated`);
    else if (LONG_GUIDE_FIELDS.has(key)) push(`guide.${key}`, label, from, to, `${label} ${to ? 'updated' : 'cleared'}`);
    else push(`guide.${key}`, label, from, to, `${label}: ${from || 'not set'} → ${to || 'not set'}`);
  });
  return changes;
}

export function summarizeChanges(changes, max = 4) {
  if (!changes.length) return '';
  const shown = changes.slice(0, max).map((change) => change.summary);
  const rest = changes.length - shown.length;
  return `${shown.join(' · ')}${rest > 0 ? ` · +${rest} more` : ''}`;
}

/**
 * Agents who should be told about a change to a listing: its managing agent plus every agent
 * connected to the owner. Never the person who made the change.
 */
export function agentsToNotify({ listing, actorAgentId = null, links = [], listings = [] }) {
  if (!listing?.ownerId) return [];
  const agents = new Set(connectedAgentIds(listing.ownerId, { links, listings }));
  if (listing.agentId) agents.add(listing.agentId);
  if (actorAgentId) agents.delete(actorAgentId);
  return [...agents];
}
