/**
 * Shareable catalogue links for local (not yet signed-in) workspaces. Mirrors what the cloud
 * function does: one stable link per owner or agent, showing only their published stays and only
 * public details (never access codes, wifi passwords or guest instructions).
 */

import { listingCurrency } from './money';

import { newToken } from './invites';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;

export const isShareArray = (value) => Array.isArray(value) && value.every((share) => (
  share !== null && typeof share === 'object'
  && typeof share.token === 'string' && TOKEN_PATTERN.test(share.token)
  && ['owner', 'agent'].includes(share.creatorRole) && typeof share.profileId === 'string'
));

const scopeListings = (share, listings) => listings.filter((listing) => (
  (share.creatorRole === 'owner' ? listing.ownerId === share.profileId : listing.agentId === share.profileId)
  && listing.published !== false
));

export function publicListing(listing) {
  return {
    id: listing.id,
    name: typeof listing.name === 'string' ? listing.name : 'Stay',
    type: typeof listing.type === 'string' ? listing.type : 'Property',
    rate: Number(listing.rate) || 0,
    currency: listingCurrency(listing),
    location: typeof listing.location === 'string' ? listing.location : (typeof listing.area === 'string' ? listing.area : ''),
    ...(typeof listing.occ === 'string' ? { occ: listing.occ } : {}),
    amenities: Array.isArray(listing.amenities) ? listing.amenities.filter((a) => typeof a === 'string').slice(0, 20) : [],
    photos: Array.isArray(listing.photos)
      ? listing.photos.slice(0, 20).map((photo) => ({
        type: photo?.type === 'image' ? 'image' : 'placeholder',
        ...(typeof photo?.src === 'string' ? { src: photo.src } : {}),
        ...(typeof photo?.label === 'string' ? { label: photo.label } : {}),
      }))
      : [],
  };
}

/** Returns { shares, token } — reusing the creator's existing link so the URL stays stable. */
export function ensureShare(shares, { creatorRole, profileId }, listings, now = new Date().toISOString()) {
  if (!['owner', 'agent'].includes(creatorRole) || !profileId) return { error: 'Sign in as an owner or agent to share your catalogue.' };
  if (!scopeListings({ creatorRole, profileId }, listings).length) return { error: 'Add a published listing before sharing your catalogue.' };
  const existing = shares.find((share) => share.creatorRole === creatorRole && share.profileId === profileId);
  if (existing) return { shares, token: existing.token };
  const token = newToken();
  return { shares: [...shares, { token, creatorRole, profileId, createdAt: now }], token };
}

/** The catalogue a link shows right now, or { error }. */
export function resolveShare(shares, token, listings) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return { error: 'This catalogue link is invalid.' };
  const share = shares.find((item) => item.token === token);
  if (!share) return { error: 'This catalogue link is not available on this device.' };
  return {
    catalogue: {
      title: 'Shared stays',
      subtitle: 'Browse this property catalogue and save places for later.',
      listings: scopeListings(share, listings).map(publicListing),
    },
  };
}
