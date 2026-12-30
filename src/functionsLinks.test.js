import { describe, expect, it } from 'vitest';
import links from '../functions/lib/links';

const { PlanError, planCancel, planRequest, planResponse } = links;

const owner = { uid: 'owner-uid', role: 'owner', profileId: 'owner-profile' };
const agent = { uid: 'agent-uid', role: 'agent', profileId: 'agent-profile' };
const NOW = '2030-01-01T10:00:00.000Z';
const listings = {
  L1: { name: 'Garden Flat', ownerId: 'owner-profile', agentId: '' },
  L2: { name: 'Lekki Loft', ownerId: 'owner-profile', agentId: 'someone-else' },
  L3: { ownerId: 'other-owner', agentId: '' },
  L4: { ownerId: 'owner-profile', agentId: 'agent-profile' },
};
const code = (fn) => { try { fn(); return null; } catch (error) { expect(error).toBeInstanceOf(PlanError); return error.code; } };
const request = (overrides = {}) => planRequest({
  actor: owner, agentId: 'agent-profile', listingIds: ['L1'], message: ' hello ', listingsById: listings, existingLinks: [], agentExists: true, now: NOW, newId: 'LINK1', ...overrides,
});

describe('planRequest', () => {
  it('builds a waiting request in the owner’s name', () => {
    expect(request({ listingIds: ['L1', 'L2', 'L1'] })).toEqual({
      id: 'LINK1', ownerId: 'owner-profile', ownerUid: 'owner-uid', agentId: 'agent-profile', listingIds: ['L1', 'L2'], listingNames: { L1: 'Garden Flat', L2: 'Lekki Loft' }, status: 'pending', message: 'hello', requestedAt: NOW, respondedAt: null,
    });
    expect(request({ message: undefined }).message).toBe('');
  });

  it('only lets an owner ask, about their own properties, of a real agent', () => {
    expect(code(() => request({ actor: agent }))).toBe('permission-denied');
    expect(code(() => request({ actor: { ...owner, role: 'client' } }))).toBe('permission-denied');
    expect(code(() => request({ agentExists: false }))).toBe('not-found');
    expect(code(() => request({ agentId: '' }))).toBe('not-found');
    expect(code(() => request({ listingIds: ['L1', 'L3'] }))).toBe('permission-denied');
    expect(code(() => request({ listingIds: ['missing'] }))).toBe('permission-denied');
    // Ownership also counts when only the account id matches.
    expect(request({ listingsById: { L1: { ownerId: 'x', ownerUid: 'owner-uid' } } }).listingIds).toEqual(['L1']);
  });

  it('checks the input', () => {
    expect(code(() => request({ listingIds: [] }))).toBe('invalid-argument');
    expect(code(() => request({ listingIds: 'L1' }))).toBe('invalid-argument');
    expect(code(() => request({ listingIds: [''] }))).toBe('invalid-argument');
    expect(code(() => request({ listingIds: Array.from({ length: 26 }, (_, index) => `L${index}`) }))).toBe('invalid-argument');
    expect(code(() => request({ message: 'x'.repeat(501) }))).toBe('invalid-argument');
    expect(code(() => request({ message: 42 }))).toBe('invalid-argument');
  });

  it('refuses a duplicate or pointless request', () => {
    const waiting = { ownerId: 'owner-profile', agentId: 'agent-profile', status: 'pending', listingIds: ['L1'] };
    expect(code(() => request({ existingLinks: [waiting] }))).toBe('already-exists');
    expect(code(() => request({ listingIds: ['L1', 'L2'], existingLinks: [waiting] }))).toBe('already-exists');
    expect(request({ existingLinks: [{ ...waiting, status: 'declined' }] })).toBeTruthy();
    expect(request({ existingLinks: [{ ...waiting, agentId: 'another' }] })).toBeTruthy();
    expect(request({ existingLinks: [{ ...waiting, listingIds: ['L2'] }] })).toBeTruthy();
    expect(code(() => request({ listingIds: ['L4'] }))).toBe('already-exists');
    expect(request({ listingIds: ['L4', 'L1'] }).listingIds).toEqual(['L4', 'L1']);
  });
});

describe('planCancel', () => {
  const link = { ownerId: 'owner-profile', status: 'pending' };
  it('lets the owner withdraw a waiting request', () => {
    expect(planCancel({ actor: owner, link, now: NOW })).toEqual({ status: 'ended', respondedAt: NOW });
  });
  it('refuses anyone else, missing requests and answered ones', () => {
    expect(code(() => planCancel({ actor: owner, link: null, now: NOW }))).toBe('not-found');
    expect(code(() => planCancel({ actor: agent, link, now: NOW }))).toBe('permission-denied');
    expect(code(() => planCancel({ actor: { ...owner, profileId: 'other' }, link, now: NOW }))).toBe('permission-denied');
    expect(code(() => planCancel({ actor: owner, link: { ...link, status: 'active' }, now: NOW }))).toBe('failed-precondition');
  });
});

describe('planResponse', () => {
  const link = {
    id: 'LINK1', ownerId: 'owner-profile', agentId: 'agent-profile', status: 'pending', listingIds: ['L1', 'L2'],
  };
  const respond = (overrides = {}) => planResponse({
    actor: agent, link, accept: true, listingsById: listings, ownerLinks: [], now: NOW, ...overrides,
  });

  it('accepting activates the link and hands the listings to the agent', () => {
    expect(respond()).toEqual({
      linkUpdate: { status: 'active', respondedAt: NOW },
      listingUpdates: [{ id: 'L1', agentId: 'agent-profile' }, { id: 'L2', agentId: 'agent-profile' }],
      endedLinkIds: [],
    });
  });

  it('ends the owner’s other waiting requests that overlap, and no others', () => {
    const ownerLinks = [
      link,
      { id: 'A', status: 'pending', listingIds: ['L2'] },
      { id: 'B', status: 'pending', listingIds: ['L9'] },
      { id: 'C', status: 'declined', listingIds: ['L1'] },
      { id: 'D', status: 'pending', listingIds: ['L1', 'L9'] },
    ];
    expect(respond({ ownerLinks }).endedLinkIds).toEqual(['A', 'D']);
  });

  it('declining changes only the link', () => {
    expect(respond({ accept: false })).toEqual({ linkUpdate: { status: 'declined', respondedAt: NOW }, listingUpdates: [], endedLinkIds: [] });
  });

  it('refuses the wrong person, a missing or answered request, and listings that changed hands', () => {
    expect(code(() => respond({ link: null }))).toBe('not-found');
    expect(code(() => respond({ actor: owner }))).toBe('permission-denied');
    expect(code(() => respond({ actor: { ...agent, profileId: 'someone' } }))).toBe('permission-denied');
    expect(code(() => respond({ link: { ...link, status: 'active' } }))).toBe('failed-precondition');
    expect(code(() => respond({ listingsById: { L1: listings.L1 } }))).toBe('failed-precondition');
    expect(code(() => respond({ listingsById: { L1: listings.L1, L2: { ...listings.L2, ownerId: 'new-owner' } } }))).toBe('failed-precondition');
    expect(respond({ actor: { ...agent, role: 'subagent' } }).linkUpdate.status).toBe('active');
    // A declined answer never needs the listings.
    expect(respond({ accept: false, listingsById: {} }).linkUpdate.status).toBe('declined');
  });
});
