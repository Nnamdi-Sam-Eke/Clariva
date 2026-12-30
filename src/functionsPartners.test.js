import { describe, expect, it } from 'vitest';
import * as client from './lib/partner';
import server from '../functions/lib/partners';

const {
  planAnswer, planChange, planMarkup, planPartnerBooking, planRequest, isLive,
} = server;
const NOW = '2030-01-01T10:00:00.000Z';
const owner = { uid: 'owner-uid', role: 'owner', profileId: 'owner-1' };
const agent = { uid: 'agent-uid', role: 'agent', profileId: 'agent-1' };
const outcome = (fn) => { try { return { ok: fn() }; } catch (error) { expect(error.constructor.name).toBe('PlanError'); return { error: error.message, code: error.code }; } };
const code = (fn) => outcome(fn).code || null;

const listing = {
  id: 'L1', ownerId: 'owner-1', agentId: 'manager-1', partnerOpen: true, partnerMaxMarkup: 25, rate: 50000, cleaningFee: 10000, currency: 'NGN', published: true,
};
const offer = (overrides = {}) => ({
  id: 'PO1', listingId: 'L1', ownerId: 'owner-1', agentId: 'agent-1', status: 'pending', maxMarkup: 25, markupPercent: null, createdAt: NOW, ...overrides,
});

describe('planRequest', () => {
  it('makes a waiting offer in the agent’s name, with the owner’s cap', () => {
    expect(planRequest({ actor: agent, listing, now: NOW })).toEqual({
      listingId: 'L1', ownerId: 'owner-1', agentId: 'agent-1', status: 'pending', maxMarkup: 25, markupPercent: null, createdAt: NOW,
    });
    expect(planRequest({ actor: agent, listing: { ...listing, partnerMaxMarkup: undefined }, now: NOW }).maxMarkup).toBe(20);
  });

  it('refuses everyone but an agent, and properties not open to partners', () => {
    expect(code(() => planRequest({ actor: owner, listing, now: NOW }))).toBe('permission-denied');
    expect(code(() => planRequest({ actor: { ...agent, role: 'client' }, listing, now: NOW }))).toBe('permission-denied');
    expect(code(() => planRequest({ actor: agent, listing: null, now: NOW }))).toBe('failed-precondition');
    expect(code(() => planRequest({ actor: agent, listing: { ...listing, ownerId: '' }, now: NOW }))).toBe('failed-precondition');
    expect(code(() => planRequest({ actor: agent, listing: { ...listing, partnerOpen: false }, now: NOW }))).toBe('failed-precondition');
    expect(code(() => planRequest({ actor: agent, listing: { ...listing, agentId: 'agent-1' }, now: NOW }))).toBe('failed-precondition');
  });

  it('refuses a second open request for the same property, but not after one ended', () => {
    ['pending', 'active', 'paused'].forEach((status) => {
      expect(code(() => planRequest({ actor: agent, listing, existingOffers: [offer({ status })], now: NOW }))).toBe('already-exists');
    });
    ['declined', 'revoked', 'ended'].forEach((status) => {
      expect(planRequest({ actor: agent, listing, existingOffers: [offer({ status })], now: NOW })).toBeTruthy();
    });
    expect(planRequest({ actor: agent, listing, existingOffers: [offer({ agentId: 'other' }), offer({ listingId: 'L2' })], now: NOW })).toBeTruthy();
  });
});

describe('planAnswer', () => {
  const answer = (overrides = {}) => planAnswer({
    actor: owner, offer: offer(), approve: true, now: NOW, ...overrides,
  });
  it('approves with the owner’s cap, a changed cap, or declines', () => {
    expect(answer()).toEqual({ status: 'active', maxMarkup: 25, respondedAt: NOW });
    expect(answer({ maxMarkup: '10' }).maxMarkup).toBe(10);
    expect(answer({ maxMarkup: 0 }).maxMarkup).toBe(0);
    expect(answer({ maxMarkup: '' }).maxMarkup).toBe(25);
    expect(answer({ approve: false, maxMarkup: 5 })).toEqual({ status: 'declined', maxMarkup: 25, respondedAt: NOW });
  });
  it('refuses the wrong person, a missing or answered request, and a bad cap', () => {
    expect(code(() => answer({ offer: null }))).toBe('not-found');
    expect(code(() => answer({ actor: agent }))).toBe('permission-denied');
    expect(code(() => answer({ actor: { ...owner, profileId: 'owner-2' } }))).toBe('permission-denied');
    expect(code(() => answer({ approve: 'yes' }))).toBe('invalid-argument');
    expect(code(() => answer({ offer: offer({ status: 'active' }) }))).toBe('failed-precondition');
    ['1.5', 101, -1, 'abc'].forEach((maxMarkup) => expect(code(() => answer({ maxMarkup }))).toBe('invalid-argument'));
  });
});

describe('planMarkup', () => {
  const set = (percent, overrides = {}) => planMarkup({ actor: agent, offer: offer({ status: 'active' }), percent, ...overrides });
  it('lets the agent choose a markup up to the cap', () => {
    expect(set(10)).toEqual({ markupPercent: 10 });
    expect(set('25')).toEqual({ markupPercent: 25 });
    expect(set(0)).toEqual({ markupPercent: 0 });
    expect(planMarkup({ actor: agent, offer: offer({ status: 'paused' }), percent: 5 }).markupPercent).toBe(5);
  });
  it('refuses others, an unapproved partnership and bad numbers', () => {
    expect(code(() => set(5, { offer: null }))).toBe('permission-denied');
    expect(code(() => set(5, { actor: owner }))).toBe('permission-denied');
    expect(code(() => set(5, { actor: { ...agent, profileId: 'other' } }))).toBe('permission-denied');
    expect(code(() => set(5, { offer: offer({ status: 'pending' }) }))).toBe('failed-precondition');
    ['', null, undefined, 1.5, -1, 'x'].forEach((value) => expect(code(() => set(value))).toBe('invalid-argument'));
    expect(outcome(() => set(26)).error).toBe('The owner allows up to 25%.');
  });
});

describe('planChange', () => {
  const change = (action, status, actor) => planChange({ actor, offer: offer({ status }), action });
  it('follows who may do what', () => {
    expect(change('pause', 'active', agent)).toEqual({ status: 'paused' });
    expect(change('resume', 'paused', agent)).toEqual({ status: 'active' });
    expect(change('end', 'pending', agent)).toEqual({ status: 'ended' });
    expect(change('end', 'paused', agent)).toEqual({ status: 'ended' });
    expect(change('revoke', 'active', owner)).toEqual({ status: 'revoked' });
    expect(change('revoke', 'pending', owner)).toEqual({ status: 'revoked' });
  });
  it('refuses everything else', () => {
    expect(code(() => planChange({ actor: agent, offer: null, action: 'pause' }))).toBe('not-found');
    expect(code(() => change('pause', 'active', { ...agent, profileId: 'other' }))).toBe('permission-denied');
    expect(code(() => change('pause', 'active', { ...owner, profileId: 'owner-2' }))).toBe('permission-denied');
    expect(code(() => change('pause', 'active', owner))).toBe('failed-precondition');
    expect(code(() => change('revoke', 'active', agent))).toBe('failed-precondition');
    expect(code(() => change('pause', 'paused', agent))).toBe('failed-precondition');
    expect(code(() => change('resume', 'active', agent))).toBe('failed-precondition');
    expect(code(() => change('end', 'declined', agent))).toBe('failed-precondition');
    expect(code(() => change('revoke', 'ended', owner))).toBe('failed-precondition');
    expect(code(() => change('explode', 'active', agent))).toBe('failed-precondition');
  });
});

describe('the server follows the same partner rules as the app', () => {
  const ASSERT = (label, a, b) => expect([label, b]).toEqual([label, a]);
  const STATUSES = ['pending', 'active', 'paused', 'declined', 'revoked', 'ended'];

  it('agrees on requests', () => {
    [listing, { ...listing, partnerOpen: false }, { ...listing, ownerId: '' }, { ...listing, agentId: 'agent-1' }, { ...listing, partnerMaxMarkup: undefined }].forEach((l, i) => {
      STATUSES.forEach((status) => {
        const existing = [offer({ status })];
        const a = client.requestOffer(existing, { listing: l, agentId: 'agent-1' }, NOW);
        const b = outcome(() => planRequest({ actor: agent, listing: l, existingOffers: existing, now: NOW }));
        ASSERT(`request ${i} ${status}`, a.error || 'ok', b.error || 'ok');
        if (!a.error) expect(b.ok).toMatchObject({ listingId: a.offer.listingId, ownerId: a.offer.ownerId, agentId: a.offer.agentId, status: a.offer.status, maxMarkup: a.offer.maxMarkup, markupPercent: null });
      });
    });
  });

  it('agrees on answers', () => {
    STATUSES.forEach((status) => [true, false].forEach((approve) => ['', undefined, '10', 0, 101, 1.5, 'abc'].forEach((maxMarkup) => ['owner-1', 'owner-2'].forEach((ownerId) => {
      const a = client.respondToOffer([offer({ status })], 'PO1', ownerId, { approve, maxMarkup }, NOW);
      const b = outcome(() => planAnswer({
        actor: { ...owner, profileId: ownerId }, offer: offer({ status }), approve, maxMarkup, now: NOW,
      }));
      const label = `answer ${status} ${approve} ${maxMarkup} ${ownerId}`;
      ASSERT(label, a.error || 'ok', b.error || 'ok');
      if (!a.error) expect([label, b.ok.status, b.ok.maxMarkup]).toEqual([label, a.offer.status, a.offer.maxMarkup]);
    }))));
  });

  it('agrees on markups', () => {
    STATUSES.forEach((status) => ['', 0, 5, '5', 25, 26, -1, 1.5, 'x'].forEach((percent) => ['agent-1', 'agent-2'].forEach((agentId) => {
      const a = client.setMarkup([offer({ status })], 'PO1', agentId, percent);
      const b = outcome(() => planMarkup({ actor: { ...agent, profileId: agentId }, offer: offer({ status }), percent }));
      const label = `markup ${status} ${percent} ${agentId}`;
      ASSERT(label, a.error || 'ok', b.error || 'ok');
      if (!a.error) expect([label, b.ok.markupPercent]).toEqual([label, a.offer.markupPercent]);
    })));
  });

  it('agrees on status changes', () => {
    STATUSES.forEach((status) => ['pause', 'resume', 'end', 'revoke', 'nothing'].forEach((action) => [
      { role: 'agent', id: 'agent-1' }, { role: 'owner', id: 'owner-1' }, { role: 'agent', id: 'agent-2' }, { role: 'owner', id: 'owner-2' },
    ].forEach((who) => {
      const a = client.changeStatus([offer({ status })], 'PO1', who, action);
      const b = outcome(() => planChange({ actor: { role: who.role, profileId: who.id }, offer: offer({ status }), action }));
      const label = `change ${status} ${action} ${who.role}:${who.id}`;
      ASSERT(label, a.error || 'ok', b.error || 'ok');
      if (!a.error) expect([label, b.ok.status]).toEqual([label, a.offer.status]);
    })));
  });

  it('agrees on the live test', () => {
    STATUSES.forEach((status) => [null, 0, 10].forEach((markupPercent) => {
      expect(isLive(offer({ status, markupPercent }))).toBe(client.isLive(offer({ status, markupPercent })));
    }));
  });
});

describe('planPartnerBooking', () => {
  const live = offer({ status: 'active', markupPercent: 20 });
  const rules = [{
    id: 'R', listing: 'L1', kind: 'rate', in: '2030-05-02', out: '2030-05-03', rate: 100000,
  }];
  const book = (overrides = {}) => planPartnerBooking({
    listing, offer: live, rules, checkIn: '2030-05-01', checkOut: '2030-05-04', ...overrides,
  });

  it('prices the stay itself: owner’s real rates plus the agreed markup, with no markup on the cleaning fee', () => {
    // Nights at 50,000, 100,000, 50,000 for the owner; a 20% markup for the guest.
    expect(book()).toEqual({
      partner: {
        offerId: 'PO1', agentId: 'agent-1', markupPercent: 20, ownerTotal: 200000 + 10000, markupTotal: 40000, guestTotal: 240000 + 10000,
      },
      quote: {
        currency: 'NGN', count: 3, subtotal: 240000, cleaningFee: 10000, total: 250000,
      },
    });
  });

  it('matches the app’s own partner snapshot', () => {
    const mine = client.partnerSnapshot(listing, live, '2030-05-01', '2030-05-04', rules);
    expect(book().partner).toEqual(mine);
  });

  it('refuses an offer that is not live or does not belong to this property', () => {
    expect(code(() => book({ offer: null }))).toBe('failed-precondition');
    expect(code(() => book({ offer: offer({ status: 'paused', markupPercent: 20 }) }))).toBe('failed-precondition');
    expect(code(() => book({ offer: offer({ status: 'active', markupPercent: null }) }))).toBe('failed-precondition');
    expect(code(() => book({ offer: { ...live, listingId: 'L2' } }))).toBe('failed-precondition');
    expect(code(() => book({ offer: { ...live, ownerId: 'someone-else' } }))).toBe('failed-precondition');
    expect(code(() => book({ listing: { ...listing, partnerOpen: false } }))).toBe('failed-precondition');
    expect(code(() => book({ listing: { ...listing, agentId: '' } }))).toBe('failed-precondition');
    expect(code(() => book({ listing: { ...listing, published: false } }))).toBe('failed-precondition');
  });
});
