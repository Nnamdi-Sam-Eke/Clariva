import { describe, expect, it } from 'vitest';
import {
  applyOffer, changeStatus, isLive, isOfferArray, partnerQuote, partnerSnapshot, readPartnerSettings, requestOffer, respondToOffer, sellRate, setMarkup,
} from './partner';

const NOW = '2026-11-25T10:00:00.000Z';
const listing = {
  id: 'L1', ownerId: 'O1', agentId: 'A1', rate: 50, cleaningFee: 20, partnerOpen: true, partnerMaxMarkup: 40,
};
const rule = (extra) => ({ id: 'R', listing: 'L1', createdAt: NOW, ...extra });

describe('partner agents', () => {
  it('validates the owner’s settings', () => {
    expect(readPartnerSettings({ partnerOpen: true, partnerMaxMarkup: '30' }).value).toEqual({ partnerOpen: true, partnerMaxMarkup: 30 });
    expect(readPartnerSettings({ partnerOpen: true, partnerMaxMarkup: '' }).value.partnerMaxMarkup).toBe(20);
    expect(readPartnerSettings({ partnerOpen: true, partnerMaxMarkup: '101' }).error).toMatch(/0 to 100/);
    expect(readPartnerSettings({ partnerOpen: true, partnerMaxMarkup: '2.5' }).error).toMatch(/whole number/);
    expect(readPartnerSettings({ partnerOpen: false, partnerMaxMarkup: '' }).value.partnerOpen).toBe(false);
  });

  it('lets another agent request an open owner listing, once, never the managing agent', () => {
    const first = requestOffer([], { listing, agentId: 'A2' }, NOW);
    expect(first.offer).toMatchObject({ listingId: 'L1', ownerId: 'O1', agentId: 'A2', status: 'pending', maxMarkup: 40, markupPercent: null });
    expect(isOfferArray(first.offers)).toBe(true);
    expect(requestOffer(first.offers, { listing, agentId: 'A2' }, NOW).error).toMatch(/already have/);
    expect(requestOffer([], { listing, agentId: 'A1' }, NOW).error).toMatch(/already manage/);
    expect(requestOffer([], { listing: { ...listing, partnerOpen: false }, agentId: 'A2' }, NOW).error).toMatch(/not opened/);
    expect(requestOffer([], { listing: { ...listing, ownerId: null }, agentId: 'A2' }, NOW).error).toMatch(/owner properties/);
  });

  it('lets only the owner answer, optionally changing the cap, and only once', () => {
    const { offers, offer } = requestOffer([], { listing, agentId: 'A2' }, NOW);
    expect(respondToOffer(offers, offer.id, 'O2', { approve: true }).error).toMatch(/your own/);
    expect(respondToOffer(offers, offer.id, 'O1', { approve: true, maxMarkup: '150' }).error).toMatch(/0 to 100/);
    const approved = respondToOffer(offers, offer.id, 'O1', { approve: true, maxMarkup: '25' }, NOW);
    expect(approved.offer).toMatchObject({ status: 'active', maxMarkup: 25 });
    expect(respondToOffer(approved.offers, offer.id, 'O1', { approve: false }).error).toMatch(/already been answered/);
    expect(respondToOffer(offers, offer.id, 'O1', { approve: false }, NOW).offer.status).toBe('declined');
  });

  it('keeps the agent’s markup within the owner’s cap and makes the offer live only once chosen', () => {
    let { offers, offer } = requestOffer([], { listing, agentId: 'A2' }, NOW);
    expect(setMarkup(offers, offer.id, 'A2', 10).error).toMatch(/not approved/);
    offers = respondToOffer(offers, offer.id, 'O1', { approve: true }, NOW).offers;
    expect(isLive(offers[0])).toBe(false);
    expect(setMarkup(offers, offer.id, 'A3', 10).error).toMatch(/not your/);
    expect(setMarkup(offers, offer.id, 'A2', 41).error).toMatch(/up to 40%/);
    expect(setMarkup(offers, offer.id, 'A2', -1).error).toMatch(/whole number/);
    expect(setMarkup(offers, offer.id, 'A2', '').error).toMatch(/whole number/);
    offers = setMarkup(offers, offer.id, 'A2', 40).offers;
    expect(isLive(offers[0])).toBe(true);
    expect(offers[0].markupPercent).toBe(40);
  });

  it('lets the agent pause, resume and end, and the owner revoke', () => {
    let { offers, offer } = requestOffer([], { listing, agentId: 'A2' }, NOW);
    offers = respondToOffer(offers, offer.id, 'O1', { approve: true }, NOW).offers;
    offers = setMarkup(offers, offer.id, 'A2', 20).offers;
    expect(changeStatus(offers, offer.id, { role: 'owner', id: 'O1' }, 'pause').error).toMatch(/not available/);
    offers = changeStatus(offers, offer.id, { role: 'agent', id: 'A2' }, 'pause').offers;
    expect(isLive(offers[0])).toBe(false);
    offers = changeStatus(offers, offer.id, { role: 'agent', id: 'A2' }, 'resume').offers;
    expect(isLive(offers[0])).toBe(true);
    expect(changeStatus(offers, offer.id, { role: 'owner', id: 'O2' }, 'revoke').error).toMatch(/cannot change/);
    expect(changeStatus(offers, offer.id, { role: 'owner', id: 'O1' }, 'revoke').offers[0].status).toBe('revoked');
    expect(changeStatus(offers, offer.id, { role: 'agent', id: 'A2' }, 'end').offers[0].status).toBe('ended');
  });

  it('shows guests the marked-up price while the owner’s rates and seasons stay underneath', () => {
    const offer = { id: 'PO-1', agentId: 'A2', markupPercent: 40 };
    expect(sellRate(50, 40)).toBe(70);
    expect(applyOffer(listing, offer)).toMatchObject({ rate: 70, offerId: 'PO-1', partnerAgentId: 'A2', markupPercent: 40 });
    const rules = [rule({ kind: 'rate', in: '2026-12-02', out: '2026-12-03', rate: 100 })];
    const result = partnerQuote(listing, offer, '2026-12-01', '2026-12-04', rules);
    // owner: 50 + 100 + 50 = 200 + 20 cleaning; guest: 70 + 140 + 70 = 280 + 20 cleaning
    expect(result.ownerTotal).toBe(220);
    expect(result.guestTotal).toBe(300);
    expect(result.markupTotal).toBe(80);
    expect(result.quote.groups).toEqual([{ rate: 70, count: 1 }, { rate: 140, count: 1 }, { rate: 70, count: 1 }]);
    expect(partnerSnapshot(listing, offer, '2026-12-01', '2026-12-04', rules)).toEqual({
      offerId: 'PO-1', agentId: 'A2', markupPercent: 40, ownerTotal: 220, markupTotal: 80, guestTotal: 300,
    });
  });
});
