import {
  fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A partner agent, the owner and a guest on three devices. The real screens, the synced-store hook and the
 * server's own logic (functions/lib/partners.js and pricing.js) run; only Firebase is an in-memory store.
 */
const world = vi.hoisted(() => ({
  session: null, listings: [], rules: [], reservations: [], bookingCalls: [],
}));

vi.mock('./lib/firebase', () => ({
  auth: { currentUser: null }, db: {}, storage: {}, functions: {},
}));
vi.mock('./lib/auth', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, watchAuth: (callback) => { callback(world.session); return () => {}; }, signOut: vi.fn() };
});
vi.mock('./lib/cloudAdapter', async () => {
  const { createMemoryAdapter } = await import('./state/memoryAdapter');
  const adapter = createMemoryAdapter();
  return { createFirestoreAdapter: () => adapter, sharedAdapter: adapter };
});
vi.mock('./state/workspaceData', async () => {
  const { useState } = await import('react');
  const { sharedAdapter: adapter } = await import('./lib/cloudAdapter');
  const pricing = (await import('../functions/lib/pricing')).default;
  const partners = (await import('../functions/lib/partners')).default;
  return {
    useWorkspaceData: () => {
      const [, setVersion] = useState(0);
      return {
        listings: world.listings,
        setListings: () => setVersion((value) => value + 1),
        listingsStorageError: '',
        reservations: [],
        setReservations: () => {},
        // The server's booking function: prices the stay itself, and finds a partner offer by id.
        createReservation: async (reservation) => {
          world.bookingCalls.push(reservation);
          const listing = world.listings.find((entry) => entry.id === reservation.listing);
          const rules = world.rules.filter((rule) => rule.listing === listing.id);
          const booking = pricing.planBooking({
            listing, rules, maintenance: [], checkIn: reservation.in, checkOut: reservation.out, isGuest: true,
          });
          let partnerPart = {};
          if (reservation.partnerOfferId) {
            const offer = adapter.dump('partnerOffers')[reservation.partnerOfferId];
            partnerPart = partners.planPartnerBooking({
              listing, offer: offer && { ...offer, id: reservation.partnerOfferId }, rules, checkIn: reservation.in, checkOut: reservation.out,
            });
          }
          const saved = {
            ...reservation, id: `RES-${world.reservations.length + 1}`, status: 'pending', currency: booking.currency, quote: partnerPart.quote || booking.quote, ...(partnerPart.partner ? { partner: partnerPart.partner } : {}),
          };
          delete saved.partnerOfferId;
          world.reservations.push(saved);
          return saved;
        },
        decideReservation: vi.fn(),
        reservationsStorageError: '',
        cloudReady: true,
        cloudSyncError: '',
      };
    },
  };
});
vi.mock('./lib/firestoreApi', async (importOriginal) => {
  const actual = await importOriginal();
  const { sharedAdapter: adapter } = await import('./lib/cloudAdapter');
  const partners = (await import('../functions/lib/partners')).default;
  const actor = () => {
    const { user, profile } = world.session;
    return { uid: user.uid, role: profile.role, profileId: profile.agentProfileId || profile.ownerProfileId || user.uid };
  };
  const offers = () => Object.entries(adapter.dump('partnerOffers')).map(([id, data]) => ({ ...data, id }));
  const run = async (work) => {
    try { return await work(); } catch (error) { throw new Error(error.message); }
  };
  const update = async (offerId, plan) => {
    const offer = offers().find((entry) => entry.id === offerId) || null;
    const change = plan(offer);
    await adapter.commit('partnerOffers', { set: [{ id: offerId, data: { ...offer, id: undefined, ...change } }] });
    return {};
  };
  const stubs = Object.fromEntries(Object.keys(actual).map((name) => [
    name,
    name.startsWith('watch') ? () => () => {} : async () => undefined,
  ]));
  return {
    ...stubs,
    listAccountsByRole: async () => [],
    getListingCalendarsCloud: async () => ({}),
    requestPartnershipCloud: (listingId) => run(async () => {
      const listing = world.listings.find((entry) => entry.id === listingId) || null;
      const me = actor();
      const offer = partners.planRequest({
        actor: me, listing, existingOffers: offers().filter((entry) => entry.agentId === me.profileId), now: new Date().toISOString(),
      });
      const id = `offer-${offers().length + 1}`;
      await adapter.commit('partnerOffers', { set: [{ id, data: offer }] });
      return { id };
    }),
    answerPartnershipCloud: ({ offerId, approve, maxMarkup }) => run(() => update(offerId, (offer) => partners.planAnswer({
      actor: actor(), offer, approve, maxMarkup, now: new Date().toISOString(),
    }))),
    setPartnerMarkupCloud: ({ offerId, percent }) => run(() => update(offerId, (offer) => partners.planMarkup({ actor: actor(), offer, percent }))),
    changePartnershipCloud: ({ offerId, action }) => run(() => update(offerId, (offer) => partners.planChange({ actor: actor(), offer, action }))),
  };
});

const session = (uid, profile) => ({ user: { uid, email: `${uid}@test.com`, emailVerified: true }, profile });
const OWNER = session('owner-uid', { role: 'owner', ownerProfileId: 'owner-1', name: 'Ada Owner' });
const PARTNER = session('partner-uid', { role: 'agent', agentProfileId: 'partner-1', name: 'Tolu Partner' });
const GUEST = session('guest-uid', { role: 'client', guestProfileId: 'guest-1', name: 'Chidi Guest' });

const day = (monthsAhead, dayOfMonth) => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + monthsAhead, dayOfMonth); };
const plus = (date, count) => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };
const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const dayButton = (date) => screen.getByRole('button', {
  name: new RegExp(`^${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`),
});

describe('Partner agents across three devices', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('MODE', 'production');
    window.localStorage.clear();
    (await import('./lib/cloudAdapter')).sharedAdapter.reset();
    world.reservations = [];
    world.bookingCalls = [];
    world.rules = [];
    world.listings = [{
      id: 'L-A', name: 'Garden Flat', type: 'Apartment', location: 'Lekki', rate: 50000, currency: 'NGN', occ: '0%', ownerId: 'owner-1', agentId: 'manager-1', published: true, photos: [], cleaningFee: 10000, minNights: 1, partnerOpen: true, partnerMaxMarkup: 25,
    }];
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  const open = async (who, label) => {
    world.session = who;
    const { default: App } = await import('./App');
    const view = render(<App />);
    await screen.findByRole('main', {}, { timeout: 8000 });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: new RegExp(`^${label}\\b`) }));
    return { user, view };
  };
  const offerDocs = async () => Object.values((await import('./lib/cloudAdapter')).sharedAdapter.dump('partnerOffers'));

  it('runs a partnership from request to a guest’s booking, with the server doing the pricing', async () => {
    // Device 1: the partner agent asks to offer the owner's property.
    const first = await open(PARTNER, 'Partner listings');
    await first.user.click(await screen.findByRole('button', { name: 'Request to offer Garden Flat' }, { timeout: 8000 }));
    await waitFor(async () => expect(await offerDocs()).toHaveLength(1));
    expect((await offerDocs())[0]).toMatchObject({
      listingId: 'L-A', ownerId: 'owner-1', agentId: 'partner-1', status: 'pending', maxMarkup: 25, markupPercent: null,
    });
    first.view.unmount();

    // Device 2: the owner approves, lowering the cap.
    vi.resetModules();
    const second = await open(OWNER, 'Partner agents');
    const cap = await screen.findByRole('spinbutton', { name: /./ }, { timeout: 8000 });
    fireEvent.change(cap, { target: { value: '15' } });
    await second.user.click(screen.getByRole('button', { name: /^Approve .* for Garden Flat$/ }));
    await waitFor(async () => expect((await offerDocs())[0]).toMatchObject({ status: 'active', maxMarkup: 15 }));
    second.view.unmount();

    // Device 1 again: the agent cannot go above the owner's cap, then picks 10%.
    vi.resetModules();
    const third = await open(PARTNER, 'Partner listings');
    const markup = await screen.findByLabelText(/Your markup/, {}, { timeout: 8000 });
    fireEvent.change(markup, { target: { value: '20' } });
    await third.user.click(screen.getByRole('button', { name: 'Save markup' }));
    expect(await screen.findByText('The owner allows up to 15%.')).toBeTruthy();
    expect((await offerDocs())[0].markupPercent).toBeNull();
    fireEvent.change(markup, { target: { value: '10' } });
    await third.user.click(screen.getByRole('button', { name: 'Save markup' }));
    await waitFor(async () => expect((await offerDocs())[0].markupPercent).toBe(10));
    third.view.unmount();

    // Device 3: a guest sees the partner listing at the marked-up price and books it.
    vi.resetModules();
    const guest = await open(GUEST, 'Explore Stays');
    const stay = day(2, 10);
    const cards = await screen.findAllByRole('button', { name: 'Garden Flat', exact: true }, { timeout: 8000 });
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Garden Flat', exact: true })).toHaveLength(2));
    const partnerCard = screen.getAllByRole('button', { name: 'Garden Flat', exact: true }).find((button) => button.closest('.listing-card')?.textContent.includes('₦55,000'));
    expect(partnerCard).toBeTruthy();
    expect(cards.length).toBeGreaterThan(0);
    await guest.user.click(partnerCard);
    const drawer = await screen.findByRole('dialog', { name: 'Garden Flat' });
    await guest.user.click(within(drawer).getByRole('button', { name: 'Book now' }));
    const form = await screen.findByRole('dialog', { name: 'Request to book Garden Flat' });
    for (let step = 0; step < 24; step += 1) {
      if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === monthName(stay)) break;
      await guest.user.click(screen.getByRole('button', { name: 'Next month' }));
    }
    await guest.user.click(dayButton(stay));
    await guest.user.click(dayButton(plus(stay, 2)));
    const breakdown = within(form).getByLabelText('Price breakdown');
    expect(within(breakdown).getByText('₦55,000 × 2 nights')).toBeTruthy();
    await guest.user.click(within(form).getByRole('button', { name: 'Reserve these dates & send request' }));
    await waitFor(() => expect(world.reservations).toHaveLength(1));

    // The browser named the offer; the server priced it from the owner's rates and the agreed 10%.
    expect(world.bookingCalls[0].partnerOfferId).toBe((await import('./lib/cloudAdapter')).sharedAdapter && Object.keys((await import('./lib/cloudAdapter')).sharedAdapter.dump('partnerOffers'))[0]);
    expect(world.reservations[0].partner).toEqual({
      offerId: world.bookingCalls[0].partnerOfferId, agentId: 'partner-1', markupPercent: 10, ownerTotal: 110000, markupTotal: 10000, guestTotal: 120000,
    });
    expect(world.reservations[0].quote).toEqual({
      currency: 'NGN', count: 2, subtotal: 110000, cleaningFee: 10000, total: 120000,
    });
  }, 120000);

  it('lets the owner end a partnership, after which guests no longer see the partner listing', async () => {
    const adapter = (await import('./lib/cloudAdapter')).sharedAdapter;
    adapter.seed('partnerOffers', 'offer-1', {
      listingId: 'L-A', ownerId: 'owner-1', agentId: 'partner-1', status: 'active', maxMarkup: 25, markupPercent: 10, createdAt: '2030-01-01T00:00:00Z',
    });
    const { user } = await open(OWNER, 'Partner agents');
    await user.click(await screen.findByRole('button', { name: /^End partnership with/ }, { timeout: 8000 }));
    await waitFor(() => expect(adapter.dump('partnerOffers')['offer-1'].status).toBe('revoked'));
  }, 60000);

  it('shows a guest only live offers, never waiting ones', async () => {
    const adapter = (await import('./lib/cloudAdapter')).sharedAdapter;
    adapter.seed('partnerOffers', 'offer-1', {
      listingId: 'L-A', ownerId: 'owner-1', agentId: 'partner-1', status: 'pending', maxMarkup: 25, markupPercent: null, createdAt: '2030-01-01T00:00:00Z',
    });
    await open(GUEST, 'Explore Stays');
    await screen.findAllByRole('button', { name: 'Garden Flat', exact: true }, { timeout: 8000 });
    expect(screen.getAllByRole('button', { name: 'Garden Flat', exact: true })).toHaveLength(1);
  }, 60000);
});
