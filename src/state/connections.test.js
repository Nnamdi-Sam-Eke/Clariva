import { describe, expect, it } from 'vitest';
import {
  agentsToNotify, buildHoldRequest, buildLinkRequest, connectedAgentIds, connectedOwnerIds, diffListing,
  findDateConflict, summarizeChanges, visibleListingsForAgent,
} from './connections';

const listings = [
  { id: 'L1', ownerId: 'O1', agentId: 'A1', name: 'Villa', rate: 200 },
  { id: 'L2', ownerId: 'O1', agentId: 'A2', name: 'Loft', rate: 100 },
  { id: 'L3', ownerId: 'O2', agentId: 'A2', name: 'Flat', rate: 90 },
  { id: 'L4', ownerId: 'O3', agentId: '', name: 'Cottage', rate: 80 },
];

describe('owner and agent connections', () => {
  it('connects through an accepted request or an assigned listing', () => {
    const links = [{ id: 'k', ownerId: 'O3', agentId: 'A1', status: 'active', listingIds: [] }];
    expect(connectedOwnerIds('A1', { links, listings }).sort()).toEqual(['O1', 'O3']);
    expect(connectedAgentIds('O1', { links, listings }).sort()).toEqual(['A1', 'A2']);
    expect(connectedOwnerIds('A1', { links: [{ ...links[0], status: 'pending' }], listings })).toEqual(['O1']);
  });

  it('shows an agent every listing of connected owners and nothing else', () => {
    const ids = visibleListingsForAgent('A1', { listings, links: [] }).map((listing) => listing.id);
    expect(ids).toEqual(['L1', 'L2']);
    expect(visibleListingsForAgent('A1', { listings, links: [], scope: 'all' })).toHaveLength(4);
  });

  it('builds trimmed requests and holds', () => {
    const link = buildLinkRequest({ ownerId: 'O1', agentId: 'A1', listingIds: ['L1', 'L1', 'L2'], message: '  hi  ' });
    expect(link).toMatchObject({ status: 'pending', listingIds: ['L1', 'L2'], message: 'hi' });
    const hold = buildHoldRequest({ listing: listings[0], agentId: 'A1', in: '2026-12-01', out: '2026-12-03', note: ' vip ' });
    expect(hold).toMatchObject({ ownerId: 'O1', listingId: 'L1', status: 'pending', note: 'vip' });
  });

  it('finds date conflicts with stays, maintenance and other waiting holds', () => {
    const reservations = [{ id: 'R', listing: 'L1', status: 'confirmed', in: '2026-12-05', out: '2026-12-08' }];
    const maintenanceBlocks = [{ id: 'M', listing: 'L1', in: '2026-12-10', out: '2026-12-12' }];
    const holds = [{ id: 'H', listingId: 'L1', status: 'pending', in: '2026-12-20', out: '2026-12-22' }];
    const base = { listingId: 'L1', reservations, maintenanceBlocks, holds };
    expect(findDateConflict({ ...base, in: '2026-12-07', out: '2026-12-09' })?.kind).toBe('stay');
    expect(findDateConflict({ ...base, in: '2026-12-11', out: '2026-12-13' })?.kind).toBe('maintenance');
    expect(findDateConflict({ ...base, in: '2026-12-21', out: '2026-12-23' })?.kind).toBe('hold');
    expect(findDateConflict({ ...base, in: '2026-12-08', out: '2026-12-10' })).toBeNull();
  });
});

describe('auto jobs: listing change watcher', () => {
  const before = {
    id: 'L1', ownerId: 'O1', agentId: 'A1', name: 'Villa', type: 'Villa', rate: 200, published: true,
    amenities: ['Wi-Fi'], photos: [{ type: 'image', src: 'a' }],
    guestGuide: { checkIn: '2 PM', wifiPassword: 'old-secret' },
  };

  it('describes what changed in plain language', () => {
    const after = { ...before, rate: 240, amenities: ['Wi-Fi', 'Pool'], photos: [{ type: 'image', src: 'a' }, { type: 'image', src: 'b' }], guestGuide: { checkIn: '3 PM', wifiPassword: 'new-secret' } };
    const summary = summarizeChanges(diffListing(before, after), 10);
    expect(summary).toContain('Nightly rate: $200 → $240');
    expect(summary).toContain('Amenities added: Pool');
    expect(summary).toContain('Photos: 1 → 2');
    expect(summary).toContain('Check-in time: 2 PM → 3 PM');
  });

  it('never copies the Wi-Fi password into a notice', () => {
    const changes = diffListing(before, { ...before, guestGuide: { checkIn: '2 PM', wifiPassword: 'new-secret' } });
    expect(JSON.stringify(changes)).not.toContain('secret');
    expect(changes[0].summary).toBe('Wi-Fi password updated');
  });

  it('reports nothing when nothing changed', () => {
    expect(diffListing(before, { ...before })).toEqual([]);
  });

  it('notifies the managing agent and connected agents, never the person who made the change', () => {
    const links = [{ id: 'k', ownerId: 'O1', agentId: 'A3', status: 'active', listingIds: [] }];
    expect(agentsToNotify({ listing: listings[0], links, listings }).sort()).toEqual(['A1', 'A2', 'A3']);
    expect(agentsToNotify({ listing: listings[0], actorAgentId: 'A1', links, listings }).sort()).toEqual(['A2', 'A3']);
    expect(agentsToNotify({ listing: { ...listings[0], ownerId: undefined }, links, listings })).toEqual([]);
  });

  it('describes price changes in the listing’s currency', () => {
    const before = {
      id: 'L9', ownerId: 'O1', agentId: 'A1', name: 'Lekki Studio', type: 'Studio', rate: 50000, cleaningFee: 10000, currency: 'NGN', published: true,
    };
    const summary = diffListing(before, { ...before, rate: 65000, cleaningFee: 12000 }).map((change) => change.summary);
    expect(summary).toContain('Nightly rate: ₦50,000 → ₦65,000');
    expect(summary).toContain('Cleaning fee: ₦10,000 → ₦12,000');
  });
});
