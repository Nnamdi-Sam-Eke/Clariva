import {
  fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Prices and availability between two devices. The real screens, the calendar hook and the server's own logic
 * (functions/lib/pricing.js) run; only Firebase is simulated by in-memory lists.
 */
const world = vi.hoisted(() => ({
  session: null, listings: [], rules: [], blocks: [], stays: [], seen: [],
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
  return {
    useWorkspaceData: () => {
      const [, setVersion] = useState(0);
      return {
        listings: world.listings,
        setListings: () => setVersion((value) => value + 1),
        listingsStorageError: '',
        reservations: [],
        setReservations: () => {},
        createReservation: vi.fn(),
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
  const pricing = (await import('../functions/lib/pricing')).default;
  const actor = () => {
    const { user, profile } = world.session;
    return { uid: user.uid, role: profile.role, profileId: profile.agentProfileId || profile.ownerProfileId || user.uid };
  };
  const manages = (listing) => {
    const me = actor();
    return (me.role === 'owner' && listing.ownerId === me.profileId) || (me.role === 'agent' && listing.agentId === me.profileId);
  };
  const run = async (work) => {
    try { return await work(); } catch (error) { throw new Error(error.message); }
  };
  const stubs = Object.fromEntries(Object.keys(actual).map((name) => [
    name,
    name.startsWith('watch') ? () => () => {} : async () => undefined,
  ]));
  return {
    ...stubs,
    listAccountsByRole: async () => [],
    getListingCalendarsCloud: async (ids) => {
      const calendars = {};
      ids.forEach((id) => {
        const listing = world.listings.find((entry) => entry.id === id);
        if (!listing) return;
        const canManage = manages(listing);
        if (!canManage && listing.published === false) return;
        calendars[id] = pricing.calendarFor({
          canManage,
          rules: world.rules.filter((rule) => rule.listing === id),
          maintenance: world.blocks.filter((block) => block.listing === id),
          stays: world.stays.filter((stay) => stay.listing === id),
        });
      });
      const answer = JSON.parse(JSON.stringify(calendars));
      world.seen.push({ role: actor().role, answer: JSON.stringify(answer) });
      return answer;
    },
    saveDayRulesCloud: ({ listingId, set, remove }) => run(async () => {
      const listing = world.listings.find((entry) => entry.id === listingId);
      if (!manages(listing)) throw new Error('You can only change the calendar of a property you manage.');
      const plan = pricing.planSaveRules({
        listing, set, remove, existing: world.rules, count: world.rules.filter((rule) => rule.listing === listingId).length,
      });
      world.rules = [...world.rules.filter((rule) => !plan.removals.includes(rule.id) && !plan.upserts.some((entry) => entry.id === rule.id)), ...plan.upserts];
      return {};
    }),
    saveMaintenanceBlocksCloud: async () => ({}),
  };
});

const session = (uid, profile) => ({ user: { uid, email: `${uid}@test.com`, emailVerified: true }, profile });
const OWNER = session('owner-uid', { role: 'owner', ownerProfileId: 'owner-1', name: 'Ada Owner' });
const GUEST = session('guest-uid', { role: 'client', guestProfileId: 'guest-1', name: 'Chidi Guest' });
const OTHER_OWNER = session('owner-2-uid', { role: 'owner', ownerProfileId: 'owner-2', name: 'Femi Owner' });

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const day = (monthsAhead, dayOfMonth) => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + monthsAhead, dayOfMonth); };
const plus = (date, count) => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };
const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const dayButton = (date) => screen.getByRole('button', {
  name: new RegExp(`^${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`),
});
const NIGHT = (date) => ({ in: iso(date), out: iso(plus(date, 1)) });

const FIRST = day(2, 10);
describe('Prices and availability across devices', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('MODE', 'production');
    window.localStorage.clear();
    world.seen = [];
    world.listings = [{
      id: 'L-A', name: 'Garden Flat', type: 'Apartment', location: 'Lekki', rate: 50000, currency: 'NGN', occ: '0%', ownerId: 'owner-1', agentId: 'agent-1', published: true, photos: [], cleaningFee: 10000, minNights: 1,
    }];
    world.rules = [
      {
        id: 'R-block', listing: 'L-A', kind: 'block', ...NIGHT(FIRST), note: 'Family visit — private', createdAt: '2030-01-01T00:00:00Z',
      },
      {
        id: 'R-rate', listing: 'L-A', kind: 'rate', in: iso(plus(FIRST, 5)), out: iso(plus(FIRST, 7)), rate: 80000, note: 'Owner’s secret rate note', createdAt: '2030-01-02T00:00:00Z',
      },
    ];
    world.blocks = [];
    world.stays = [{ listing: 'L-A', in: iso(plus(FIRST, 12)), out: iso(plus(FIRST, 14)) }];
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

  it('shows a guest the owner’s prices and unavailable nights, and none of the private notes', async () => {
    const { user } = await open(GUEST, 'Explore Stays');
    await user.click(await screen.findByRole('button', { name: 'Garden Flat', exact: true }, { timeout: 8000 }));
    const drawer = await screen.findByRole('dialog', { name: 'Garden Flat' });
    await user.click(within(drawer).getByRole('button', { name: 'Book now' }));
    const form = await screen.findByRole('dialog', { name: 'Request to book Garden Flat' });
    for (let step = 0; step < 24; step += 1) {
      if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === monthName(FIRST)) break;
      await user.click(screen.getByRole('button', { name: 'Next month' }));
    }
    await waitFor(() => expect(dayButton(FIRST).disabled).toBe(true)); // the owner blocked it
    expect(dayButton(plus(FIRST, 12)).disabled).toBe(true); // someone else's stay
    expect(dayButton(plus(FIRST, 13)).disabled).toBe(true);
    expect(dayButton(plus(FIRST, 3)).disabled).toBe(false);

    await user.click(dayButton(plus(FIRST, 5)));
    await user.click(dayButton(plus(FIRST, 7)));
    const breakdown = within(form).getByLabelText('Price breakdown');
    expect(within(breakdown).getByText('₦80,000 × 2 nights')).toBeTruthy();
    expect(within(breakdown).getByText('Estimated total').nextSibling.textContent).toBe('₦170,000');

    // What the server sent this guest holds prices and dates, never the notes.
    const sent = world.seen.filter((entry) => entry.role === 'client').map((entry) => entry.answer).join('');
    expect(sent).toContain('80000');
    expect(sent).not.toMatch(/Family visit|secret rate|"note"/);
  }, 60000);

  it('gives the owner their own rules, notes included, and saves a new price through the server', async () => {
    const { user } = await open(OWNER, 'Calendar');
    await screen.findByRole('heading', { level: 2, name: monthName(new Date()) }, { timeout: 8000 });
    await user.selectOptions(screen.getByLabelText('Filter calendar by property'), 'Garden Flat');
    const panel = await screen.findByRole('region', { name: 'Day controls for Garden Flat' });
    expect(world.seen.some((entry) => entry.role === 'owner' && entry.answer.includes('Family visit'))).toBe(true);

    const start = plus(FIRST, 20);
    fireEvent.change(within(panel).getByLabelText('Rule start date'), { target: { value: iso(start) } });
    fireEvent.change(within(panel).getByLabelText('Rule end date'), { target: { value: iso(plus(start, 2)) } });
    await user.click(within(panel).getByRole('radio', { name: 'Set a nightly price' }));
    await user.type(within(panel).getByLabelText('Nightly price'), '120000');
    await user.click(within(panel).getByRole('button', { name: 'Apply price' }));
    await waitFor(() => expect(world.rules.find((rule) => rule.kind === 'rate' && rule.in === iso(start)))
      .toMatchObject({ listing: 'L-A', rate: 120000, out: iso(plus(start, 3)) }));
    expect(world.rules).toHaveLength(3);
  }, 60000);

  it('shows an owner nothing of a property they do not run', async () => {
    await open(OTHER_OWNER, 'Calendar');
    await waitFor(() => expect(document.body.textContent).not.toContain('Family visit'));
    expect(world.seen.every((entry) => !entry.answer.includes('Family visit'))).toBe(true);
  }, 60000);
});
