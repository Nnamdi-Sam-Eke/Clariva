import { describe, expect, it } from 'vitest';
import { ensureShare, publicListing, resolveShare } from './catalogueShare';

const listings = [
  { id: 'L1', name: 'Villa', rate: 200, ownerId: 'O1', agentId: 'A1', published: true, amenities: ['Wifi', 7], guestGuide: { wifiPassword: 'secret', instructions: 'Gate code 1234' }, photos: [{ type: 'image', src: 'data:x', label: 'Front' }] },
  { id: 'L2', name: 'Flat', rate: 90, ownerId: 'O2', agentId: 'A1' },
  { id: 'L3', name: 'Draft', rate: 50, ownerId: 'O1', agentId: 'A1', published: false },
];

describe('local catalogue links', () => {
  it('creates one stable link per creator and refuses empty catalogues', () => {
    const first = ensureShare([], { creatorRole: 'agent', profileId: 'A1' }, listings);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{10,}$/);
    const again = ensureShare(first.shares, { creatorRole: 'agent', profileId: 'A1' }, listings);
    expect(again.token).toBe(first.token);
    expect(again.shares).toHaveLength(1);
    expect(ensureShare([], { creatorRole: 'owner', profileId: 'O9' }, listings).error).toMatch(/published listing/);
    expect(ensureShare([], { creatorRole: 'client', profileId: 'G1' }, listings).error).toMatch(/owner or agent/);
  });

  it('shows only the creator’s published stays, with public details only', () => {
    const { shares, token } = ensureShare([], { creatorRole: 'owner', profileId: 'O1' }, listings);
    const { catalogue } = resolveShare(shares, token, listings);
    expect(catalogue.listings.map((l) => l.id)).toEqual(['L1']);
    expect(catalogue.listings[0]).toEqual({
      id: 'L1', name: 'Villa', type: 'Property', rate: 200, currency: 'USD', location: '', amenities: ['Wifi'], photos: [{ type: 'image', src: 'data:x', label: 'Front' }],
    });
    expect(JSON.stringify(catalogue)).not.toMatch(/secret|1234/);
    expect(publicListing({ id: 'x' }).name).toBe('Stay');
  });

  it('follows the live listings and rejects bad or unknown tokens', () => {
    const { shares, token } = ensureShare([], { creatorRole: 'agent', profileId: 'A1' }, listings);
    const later = [...listings, { id: 'L4', name: 'New', rate: 70, agentId: 'A1' }];
    expect(resolveShare(shares, token, later).catalogue.listings.map((l) => l.id)).toEqual(['L1', 'L2', 'L4']);
    expect(resolveShare(shares, 'short', listings).error).toMatch(/invalid/);
    expect(resolveShare(shares, 'abcdefghijklmnop', listings).error).toMatch(/not available/);
  });
});
