import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Two people on two devices, one shared store. The real screens, the synced-store hook and the server's
 * decision logic (functions/lib/links.js) all run; only Firebase itself is simulated by an in-memory store.
 */
const world = vi.hoisted(() => ({
  session: null,
  listings: [],
  users: [],
}));

vi.mock('./lib/firebase', () => ({
  auth: { currentUser: null }, db: {}, storage: {}, functions: {},
}));
vi.mock('./lib/auth', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    watchAuth: (callback) => { callback(world.session); return () => {}; },
    signOut: vi.fn(),
  };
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
  const { sharedAdapter: adapter } = await import('./lib/cloudAdapter');
  const links = (await import('../functions/lib/links')).default;
  const actor = () => {
    const { user, profile } = world.session;
    return { uid: user.uid, role: profile.role, profileId: profile.agentProfileId || profile.ownerProfileId || user.uid };
  };
  const linksNow = () => Object.entries(adapter.dump('agentLinks')).map(([id, data]) => ({ ...data, id }));
  const listingsById = () => Object.fromEntries(world.listings.map((listing) => [listing.id, listing]));
  // Plan errors reach the screen as plain errors with the server's message, as Firebase delivers them.
  const run = async (work) => {
    try { return await work(); } catch (error) { throw new Error(error.message); }
  };
  const stubs = Object.fromEntries(Object.keys(actual).map((name) => [
    name,
    name.startsWith('watch') ? () => () => {} : async () => undefined,
  ]));
  return {
    ...stubs,
    listFieldAccounts: async () => [],
    listAccountsByRole: async (role) => world.users.filter((entry) => entry.role === role).map((entry) => ({
      id: entry.profileId, uid: entry.uid, name: entry.name, role: role === 'agent' ? 'Agent' : 'Owner', location: '', bio: '', photoURL: '',
    })),
    requestAgentManagementCloud: ({ agentId, listingIds, message }) => run(async () => {
      const newId = `link-${linksNow().length + 1}`;
      const link = links.planRequest({
        actor: actor(),
        agentId,
        listingIds,
        message,
        listingsById: listingsById(),
        existingLinks: linksNow(),
        agentExists: world.users.some((entry) => entry.role === 'agent' && entry.profileId === agentId),
        now: new Date().toISOString(),
        newId,
      });
      await adapter.commit('agentLinks', { set: [{ id: newId, data: link }] });
      return { id: newId };
    }),
    cancelAgentLinkCloud: (linkId) => run(async () => {
      const link = linksNow().find((entry) => entry.id === linkId) || null;
      const change = links.planCancel({ actor: actor(), link, now: new Date().toISOString() });
      await adapter.commit('agentLinks', { set: [{ id: linkId, data: { ...link, ...change } }] });
      return {};
    }),
    respondToAgentLinkCloud: (linkId, accept) => run(async () => {
      const link = linksNow().find((entry) => entry.id === linkId) || null;
      const plan = links.planResponse({
        actor: actor(), link, accept, listingsById: listingsById(), ownerLinks: linksNow().filter((entry) => entry.ownerId === link?.ownerId), now: new Date().toISOString(),
      });
      const set = [{ id: linkId, data: { ...link, ...plan.linkUpdate } }];
      plan.endedLinkIds.forEach((id) => { const other = linksNow().find((entry) => entry.id === id); set.push({ id, data: { ...other, status: 'ended' } }); });
      await adapter.commit('agentLinks', { set });
      plan.listingUpdates.forEach(({ id, agentId }) => { world.listings.find((listing) => listing.id === id).agentId = agentId; });
      return {};
    }),
  };
});

const session = (uid, profile) => ({ user: { uid, email: `${uid}@test.com`, emailVerified: true }, profile });
const OWNER = session('owner-uid', { role: 'owner', ownerProfileId: 'owner-1', name: 'Ada Owner' });
const AGENT = session('agent-uid', { role: 'agent', agentProfileId: 'agent-1', name: 'Tolu Agent' });
const OTHER_AGENT = session('agent-2-uid', { role: 'agent', agentProfileId: 'agent-2', name: 'Kemi Agent' });

const open = async (user, who, label) => {
  world.session = who;
  const { default: App } = await import('./App');
  const view = render(<App />);
  await screen.findByRole('main', {}, { timeout: 8000 });
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${label}\\b`) }));
  return view;
};

describe('Owner and agent links between two devices', () => {
  beforeEach(async () => {
    vi.resetModules();
    (await import('./lib/cloudAdapter')).sharedAdapter.reset(); // the simulated Firebase starts empty every test
    vi.stubEnv('MODE', 'production');
    window.localStorage.clear();
    world.listings = [{
      id: 'L-A', name: 'Garden Flat', type: 'Apartment', location: 'Lekki', rate: 50000, currency: 'NGN', occ: '0%', ownerId: 'owner-1', agentId: '', published: true, photos: [], cleaningFee: 0, minNights: 1,
    }];
    world.users = [
      { uid: 'owner-uid', role: 'owner', profileId: 'owner-1', name: 'Ada Owner' },
      { uid: 'agent-uid', role: 'agent', profileId: 'agent-1', name: 'Tolu Agent' },
      { uid: 'agent-2-uid', role: 'agent', profileId: 'agent-2', name: 'Kemi Agent' },
    ];
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('lets an owner ask an agent, the agent accept on another device, and hands over the property', async () => {
    const { sharedAdapter } = await import('./lib/cloudAdapter');
    const user = userEvent.setup();

    // Device 1: the owner finds the real agent in the directory and asks.
    const ownerView = await open(user, OWNER, 'Agent directory');
    expect(screen.queryByText('Sam Adeyemi')).toBeNull(); // demo people are hidden when signed in
    await user.click(await screen.findByRole('button', { name: 'Request management from Tolu Agent' }, { timeout: 8000 }));
    const dialog = await screen.findByRole('dialog', { name: /Tolu Agent/ });
    expect(within(dialog).getByRole('checkbox', { name: /Garden Flat/ }).checked).toBe(true); // every eligible property starts ticked
    await user.click(within(dialog).getByRole('button', { name: /Send request/ }));
    await waitFor(() => expect(Object.values(sharedAdapter.dump('agentLinks'))).toHaveLength(1));
    const [saved] = Object.values(sharedAdapter.dump('agentLinks'));
    expect(saved).toMatchObject({ ownerId: 'owner-1', agentId: 'agent-1', status: 'pending', listingIds: ['L-A'] });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Tolu Agent/ })).toBeNull());
    ownerView.unmount();

    // Device 2: the agent sees the request, with the owner's name, and accepts.
    const agentView = await open(user, AGENT, 'Owner Hub');
    const accept = await screen.findByRole('button', { name: 'Accept request from Ada Owner' }, { timeout: 8000 });
    await user.click(accept);
    await waitFor(() => expect(Object.values(sharedAdapter.dump('agentLinks'))[0].status).toBe('active'));
    expect(world.listings[0].agentId).toBe('agent-1');
    expect((await screen.findByRole('status', {}, { timeout: 5000 })).textContent).toMatch(/You now manage Garden Flat for Ada Owner/);
    agentView.unmount();
  }, 60000);

  it('shows the request to nobody else', async () => {
    const { sharedAdapter } = await import('./lib/cloudAdapter');
    sharedAdapter.seed('agentLinks', 'link-1', {
      ownerId: 'owner-1', agentId: 'agent-1', listingIds: ['L-A'], status: 'pending', message: '', requestedAt: '2030-01-01T00:00:00.000Z', respondedAt: null,
    });
    const user = userEvent.setup();
    await open(user, OTHER_AGENT, 'Owner Hub');
    await screen.findByRole('heading', { name: /Owner Hub/ }, { timeout: 8000 });
    expect(screen.queryByRole('button', { name: /Accept request/ })).toBeNull();
  }, 60000);

  it('tells the owner when the server refuses, and keeps the form open', async () => {
    const { sharedAdapter } = await import('./lib/cloudAdapter');
    const user = userEvent.setup();
    await open(user, OWNER, 'Agent directory');
    await user.click(await screen.findByRole('button', { name: 'Request management from Tolu Agent' }, { timeout: 8000 }));
    const dialog = await screen.findByRole('dialog', { name: /Tolu Agent/ });
    // The agent's account disappears after the directory was loaded, so the server cannot find them.
    world.users = world.users.filter((entry) => entry.profileId !== 'agent-1');
    await user.click(within(dialog).getByRole('button', { name: /Send request/ }));
    // The page behind the open form is hidden from role queries, so read the status line directly.
    await waitFor(() => expect(document.querySelector('.app-status')?.textContent).toBe('That agent could not be found.'), { timeout: 5000 });
    expect(sharedAdapter.dump('agentLinks')).toEqual({});
    expect(screen.getByRole('dialog', { name: /Tolu Agent/ })).toBeTruthy();
  }, 60000);
});
