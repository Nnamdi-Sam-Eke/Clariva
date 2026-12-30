import { describe, expect, it } from 'vitest';
import * as client from './lib/dayRules';
import { MAX_AMOUNT as CLIENT_MAX } from './lib/money';
import server from '../functions/lib/pricing';

const {
  MAX_AMOUNT, calendarFor, planBooking, planSaveBlocks, planSaveRules, publicRule, touches,
} = server;
const code = (fn) => { try { fn(); return null; } catch (error) { expect(error.constructor.name).toBe('PlanError'); return error.code; } };

// A small seeded random generator, so a failure can be reproduced.
function random(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const between = (rand, low, high) => low + Math.floor(rand() * (high - low + 1));
const dateIn = (rand, from = '2026-06-01', days = 900) => client.addDays(from, between(rand, 0, days));

function scenario(seed) {
  const rand = random(seed);
  const listing = {
    id: 'L1', rate: between(rand, 20, 400) * 100, minNights: between(rand, 1, 4), cleaningFee: pick(rand, [0, 5000, 15000]), currency: pick(rand, ['NGN', 'USD', undefined]),
  };
  const rules = Array.from({ length: between(rand, 0, 14) }, (_, index) => {
    const start = dateIn(rand);
    const kind = pick(rand, ['block', 'rate', 'minstay']);
    const rule = {
      id: `R${index}`, listing: pick(rand, ['L1', 'L1', 'L2']), kind, in: start, out: client.addDays(start, between(rand, 1, 40)), createdAt: `2026-01-${String(between(rand, 10, 28))}T00:00:00Z`,
    };
    if (kind === 'rate') rule.rate = between(rand, 10, 500) * 100;
    if (kind === 'minstay') rule.minNights = between(rand, 1, 7);
    if (rand() < 0.3) { rule.season = 'Peak'; if (rand() < 0.5) rule.yearly = true; }
    return rule;
  });
  const checkIn = dateIn(rand, '2026-06-01', 1000);
  const checkOut = client.addDays(checkIn, between(rand, 1, 21));
  return {
    listing, rules, checkIn, checkOut, markupPercent: pick(rand, [0, 5, 12, 20]),
  };
}

describe('the server prices and judges stays exactly as the client does', () => {
  it('agrees on 400 random listings, rule sets and stays', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const {
        listing, rules, checkIn, checkOut, markupPercent,
      } = scenario(seed);
      const label = `seed ${seed}`;
      for (let iso = checkIn; iso < checkOut; iso = client.addDays(iso, 1)) {
        const a = client.resolveDay(listing, iso, rules);
        const b = server.resolveDay(listing, iso, rules);
        expect([label, b.blocked, b.rate, b.minNights]).toEqual([label, a.blocked, a.rate, a.minNights]);
      }
      expect([label, server.blockedNights(listing, checkIn, checkOut, rules)]).toEqual([label, client.blockedNights(listing, checkIn, checkOut, rules)]);
      [true, false].forEach((enforceMinStay) => {
        expect([label, server.checkStayRules(listing, checkIn, checkOut, rules, { enforceMinStay })])
          .toEqual([label, client.checkStayRules(listing, checkIn, checkOut, rules, { enforceMinStay })]);
      });
      [0, markupPercent].forEach((markup) => {
        const a = client.priceStay(listing, checkIn, checkOut, rules, { markupPercent: markup });
        const b = server.priceStay(listing, checkIn, checkOut, rules, { markupPercent: markup });
        expect([label, b.subtotal, b.ownerSubtotal, b.cleaningFee, b.total, b.count, b.currency])
          .toEqual([label, a.subtotal, a.ownerSubtotal, a.cleaningFee, a.total, a.count, a.currency]);
      });
      expect(server.nightsBetween(checkIn, checkOut)).toBe(client.nightsBetween(checkIn, checkOut));
    }
  });

  it('uses the same price caps as the app', () => {
    expect(MAX_AMOUNT).toEqual(CLIENT_MAX);
  });
});

describe('planBooking', () => {
  const listing = {
    id: 'L1', rate: 50000, minNights: 2, cleaningFee: 10000, currency: 'NGN',
  };
  const rules = [
    {
      id: 'B', listing: 'L1', kind: 'block', in: '2030-03-10', out: '2030-03-12',
    },
    {
      id: 'P', listing: 'L1', kind: 'rate', in: '2030-04-01', out: '2030-04-03', rate: 80000,
    },
  ];
  const book = (overrides = {}) => planBooking({
    listing, rules, maintenance: [], checkIn: '2030-05-01', checkOut: '2030-05-04', isGuest: true, ...overrides,
  });

  it('prices a stay from the server’s own numbers, in the listing’s currency', () => {
    expect(book()).toEqual({ currency: 'NGN', quote: { currency: 'NGN', count: 3, subtotal: 150000, cleaningFee: 10000, total: 160000 } });
    expect(book({ checkIn: '2030-04-01', checkOut: '2030-04-04' }).quote).toMatchObject({ subtotal: 80000 * 2 + 50000, total: 80000 * 2 + 50000 + 10000 });
    expect(book({ listing: { ...listing, currency: undefined } }).currency).toBe('USD');
  });

  it('refuses blocked nights, whoever asks', () => {
    expect(code(() => book({ checkIn: '2030-03-09', checkOut: '2030-03-11' }))).toBe('failed-precondition');
    expect(code(() => book({ checkIn: '2030-03-09', checkOut: '2030-03-11', isGuest: false }))).toBe('failed-precondition');
    expect(book({ checkIn: '2030-03-12', checkOut: '2030-03-14' }).quote.count).toBe(2);
  });

  it('applies the minimum stay to guests only', () => {
    expect(code(() => book({ checkIn: '2030-05-01', checkOut: '2030-05-02' }))).toBe('failed-precondition');
    expect(book({ checkIn: '2030-05-01', checkOut: '2030-05-02', isGuest: false }).quote.count).toBe(1);
  });

  it('refuses dates inside maintenance', () => {
    const maintenance = [{ in: '2030-05-02', out: '2030-05-03' }];
    expect(code(() => book({ maintenance }))).toBe('failed-precondition');
    expect(book({ maintenance: [{ in: '2030-05-04', out: '2030-05-06' }] }).quote.count).toBe(3);
  });

  it('knows when ranges touch', () => {
    const ranges = [{ in: '2030-01-05', out: '2030-01-08' }];
    expect(touches('2030-01-01', '2030-01-05', ranges)).toBe(false);
    expect(touches('2030-01-01', '2030-01-06', ranges)).toBe(true);
    expect(touches('2030-01-08', '2030-01-10', ranges)).toBe(false);
    expect(touches('2030-01-07', '2030-01-10', ranges)).toBe(true);
  });
});

describe('planSaveRules', () => {
  const listing = { id: 'L1', currency: 'NGN' };
  const rule = (overrides = {}) => ({
    id: 'DAY-1-abcd', listing: 'WRONG', kind: 'block', in: '2030-03-10', out: '2030-03-12', ...overrides,
  });
  const save = (overrides = {}) => planSaveRules({
    listing, set: [rule()], remove: [], existing: [], count: 0, ...overrides,
  });

  it('keeps only known fields and forces the rule onto this property', () => {
    const { upserts } = save({
      set: [rule({
        note: ' staying ', season: 'Peak', yearly: true, source: 'ics', uid: 'abc@x', evil: 'x', rate: 5,
      })],
    });
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({
      id: 'DAY-1-abcd', listing: 'L1', kind: 'block', note: 'staying', season: 'Peak', yearly: true, source: 'ics', uid: 'abc@x',
    });
    expect(upserts[0]).not.toHaveProperty('evil');
    expect(upserts[0]).not.toHaveProperty('rate');
  });

  it('checks every field', () => {
    ['x/y', '', 'a'.repeat(101), 5].forEach((id) => expect(code(() => save({ set: [rule({ id })] }))).toBe('invalid-argument'));
    expect(code(() => save({ set: [rule({ kind: 'free' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ in: '2030-02-30' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ in: 'soon' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ in: '2030-03-12' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ out: '2033-03-12' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ kind: 'minstay', minNights: 0 })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ kind: 'minstay', minNights: 91 })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [rule({ season: 'x'.repeat(61) })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: ['nope'] }))).toBe('invalid-argument');
    expect(save({ set: [rule({ kind: 'minstay', minNights: 3 })] }).upserts[0].minNights).toBe(3);
  });

  it('applies the price cap for the listing’s currency', () => {
    const price = (rate, currency) => () => planSaveRules({ listing: { id: 'L1', currency }, set: [rule({ kind: 'rate', rate })], existing: [] });
    expect(code(price(0, 'NGN'))).toBe('invalid-argument');
    expect(code(price(50000001, 'NGN'))).toBe('invalid-argument');
    expect(code(price(100001, 'USD'))).toBe('invalid-argument');
    expect(code(price(100001, undefined))).toBe('invalid-argument');
    expect(code(price('cheap', 'NGN'))).toBe('invalid-argument');
    expect(price(250000, 'NGN')()).toBeTruthy();
    expect(price(100000, 'USD')().upserts[0].rate).toBe(100000);
  });

  it('removes only this property’s rules and never touches another’s', () => {
    const existing = [{ id: 'A', listing: 'L1' }, { id: 'B', listing: 'L2' }];
    expect(save({ set: [], remove: ['A', 'missing'], existing })).toEqual({ upserts: [], removals: ['A'] });
    expect(code(() => save({ set: [], remove: ['B'], existing }))).toBe('permission-denied');
    expect(code(() => save({ set: [rule({ id: 'B' })], existing }))).toBe('permission-denied');
    expect(code(() => save({ set: [], remove: ['bad id'], existing }))).toBe('invalid-argument');
  });

  it('limits how much can change and how many rules a property keeps', () => {
    expect(code(() => save({ set: Array.from({ length: 101 }, (_, i) => rule({ id: `R${i}` })) }))).toBe('invalid-argument');
    expect(code(() => save({ remove: Array.from({ length: 201 }, (_, i) => `R${i}`) }))).toBe('invalid-argument');
    expect(code(() => save({ count: 400 }))).toBe('resource-exhausted');
    expect(save({ count: 399 }).upserts).toHaveLength(1);
    expect(save({ count: 400, existing: [{ id: 'DAY-1-abcd', listing: 'L1' }] }).upserts).toHaveLength(1);
  });
});

describe('planSaveBlocks', () => {
  const listing = { id: 'L1' };
  const actor = { role: 'owner', profileId: 'owner-1' };
  const NOW = '2030-01-01T00:00:00.000Z';
  const block = (overrides = {}) => ({
    id: 'MAINT-1', listing: 'x', in: '2030-06-01', out: '2030-06-03', reason: 'Paint', ...overrides,
  });
  const save = (overrides = {}) => planSaveBlocks({
    actor, listing, set: [block()], existing: [], stays: [], now: NOW, ...overrides,
  });

  it('records who made it and when, on this property', () => {
    expect(save().upserts[0]).toEqual({
      id: 'MAINT-1', listing: 'L1', in: '2030-06-01', out: '2030-06-03', reason: 'Paint', actorRole: 'owner', actorId: 'owner-1', createdAt: NOW,
    });
    expect(save({ set: [block({ reason: '' })] }).upserts[0].reason).toBe('Maintenance');
  });

  it('will not put a new block on a stay, but lets an existing one be edited', () => {
    const stays = [{ in: '2030-06-02', out: '2030-06-05' }];
    expect(code(() => save({ stays }))).toBe('failed-precondition');
    const existing = [{ id: 'MAINT-1', listing: 'L1', actorRole: 'agent', actorId: 'agent-1', createdAt: '2029-01-01T00:00:00Z' }];
    expect(save({ stays, existing }).upserts[0]).toMatchObject({ actorRole: 'agent', actorId: 'agent-1', createdAt: '2029-01-01T00:00:00Z' });
  });

  it('checks dates, ids and other properties’ blocks', () => {
    expect(code(() => save({ set: [block({ in: '2030-06-03', out: '2030-06-01' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [block({ out: '2032-06-03' })] }))).toBe('invalid-argument');
    expect(code(() => save({ set: [block({ id: 'a/b' })] }))).toBe('invalid-argument');
    const existing = [{ id: 'MAINT-1', listing: 'L2' }];
    expect(code(() => save({ existing }))).toBe('permission-denied');
    expect(code(() => save({ set: [], remove: ['MAINT-1'], existing }))).toBe('permission-denied');
    expect(save({ set: [], remove: ['MAINT-1'], existing: [{ id: 'MAINT-1', listing: 'L1' }] }).removals).toEqual(['MAINT-1']);
    expect(code(() => save({ count: 200 }))).toBe('resource-exhausted');
  });
});

describe('calendarFor', () => {
  const rules = [
    {
      id: 'B', listing: 'L1', kind: 'block', in: '2030-03-10', out: '2030-03-12', note: 'Family visit', source: 'ics', uid: 'secret@airbnb',
    },
    {
      id: 'P', listing: 'L1', kind: 'rate', in: '2030-04-01', out: '2030-04-03', rate: 80000,
    },
  ];
  const maintenance = [{ in: '2030-05-01', out: '2030-05-03', reason: 'Plumber' }];
  const stays = [{ in: '2030-06-01', out: '2030-06-04', guestId: 'G1' }];

  it('gives the people who run the property everything', () => {
    const calendar = calendarFor({ canManage: true, rules, maintenance, stays });
    expect(calendar.manage).toBe(true);
    expect(calendar.rules[0].note).toBe('Family visit');
    expect(calendar.maintenance).toEqual(maintenance);
    expect(calendar.reserved).toEqual([{ in: '2030-06-01', out: '2030-06-04' }, { in: '2030-05-01', out: '2030-05-03' }]);
  });

  it('gives everyone else prices, blocked nights and taken dates, with no names, notes or reasons', () => {
    const calendar = calendarFor({ canManage: false, rules, maintenance, stays });
    expect(calendar.manage).toBe(false);
    expect(calendar.maintenance).toEqual([]);
    expect(calendar.rules.map((rule) => rule.id)).toEqual(['B', 'P']);
    const text = JSON.stringify(calendar);
    expect(text).not.toMatch(/Family visit|secret@airbnb|Plumber|G1|"note"|"source"|"uid"/);
    expect(calendar.rules[1].rate).toBe(80000);
    expect(calendar.reserved).toHaveLength(2);
    expect(publicRule(rules[0])).not.toHaveProperty('note');
  });
});
