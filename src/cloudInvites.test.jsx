import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Field workers with their own accounts, on separate devices. The real screens, the synced-store hook and the
 * server's decision logic (functions/lib/invites.js) run; only Firebase itself is an in-memory store.
 */
const world = vi.hoisted(() => ({ session: null, listings: [], users: [] }));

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
  const team = (await import('../functions/lib/invites')).default;
  const actor = () => {
    const { user, profile } = world.session;
    return { uid: user.uid, role: profile.role, profileId: profile.fieldProfileId || profile.agentProfileId || profile.ownerProfileId || user.uid };
  };
  const rows = (name) => Object.entries(adapter.dump(name)).map(([id, data]) => ({ ...data, id }));
  const byToken = (token) => rows('invites').find((invite) => invite.token === token) || null;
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
    createFieldInviteCloud: ({ label, roleTitle }) => run(async () => {
      const id = `inv-${rows('invites').length + 1}`;
      const invite = team.planCreateInvite({
        actor: actor(), label, roleTitle, token: `token-${id}-abcdefghijklmnop`, now: new Date().toISOString(),
      });
      await adapter.commit('invites', { set: [{ id, data: invite }] });
      return { id, ...invite };
    }),
    getFieldInviteCloud: (token) => run(async () => {
      const invite = byToken(token);
      const inviter = invite && world.users.find((entry) => entry.profileId === invite.inviterId);
      return team.planGetInvite({ invite, inviterName: inviter && inviter.name, now: new Date().toISOString() });
    }),
    acceptFieldInviteCloud: (token) => run(async () => {
      const invite = byToken(token);
      const me = actor();
      const linkId = invite ? `${invite.inviterRole}_${invite.inviterId}_${me.profileId}` : '';
      const existingLink = rows('fieldLinks').find((link) => link.id === linkId) || null;
      const plan = team.planAcceptInvite({
        actor: me, emailVerified: world.session.user.emailVerified, invite, staffName: world.session.profile.name, inviterName: 'Ada Owner', existingLink, now: new Date().toISOString(),
      });
      const set = [];
      await adapter.commit('invites', { set: [{ id: invite.id, data: { ...invite, id: undefined, ...plan.inviteUpdate } }] });
      if (plan.link) set.push({ id: linkId, data: plan.link });
      await adapter.commit('fieldLinks', { set });
      return { ok: true, inviterName: 'Ada Owner' };
    }),
    revokeFieldInviteCloud: (inviteId) => run(async () => {
      const invite = rows('invites').find((row) => row.id === inviteId) || null;
      const change = team.planRevokeInvite({ actor: actor(), invite });
      await adapter.commit('invites', { set: [{ id: inviteId, data: { ...invite, id: undefined, ...change } }] });
      return {};
    }),
    removeFieldLinkCloud: (linkId) => run(async () => {
      const link = rows('fieldLinks').find((row) => row.id === linkId) || null;
      const { by } = team.planRemoveLink({ actor: actor(), link });
      await adapter.commit('fieldLinks', { remove: [linkId] });
      return { ok: true, by, released: 0 };
    }),
  };
});

const session = (uid, profile, emailVerified = true) => ({ user: { uid, email: `${uid}@test.com`, emailVerified }, profile });
const OWNER = session('owner-uid', { role: 'owner', ownerProfileId: 'owner-1', name: 'Ada Owner' });
const AGENT = session('agent-uid', { role: 'agent', agentProfileId: 'agent-1', name: 'Tolu Agent' });
const WORKER = session('worker-uid', { role: 'field', fieldProfileId: 'worker-1', name: 'Bola Worker' });
const TOKEN = 'token-inv-1-abcdefghijklmnop';

const waitingInvite = (overrides = {}) => ({
  token: TOKEN, kind: 'field', inviterRole: 'owner', inviterId: 'owner-1', inviterUid: 'owner-uid', label: 'Bola', roleTitle: 'Cleaner', status: 'pending', createdAt: '2030-01-01T00:00:00.000Z', expiresAt: '2999-01-01T00:00:00.000Z', ...overrides,
});
const teamLink = () => ({
  principalRole: 'owner', principalId: 'owner-1', principalUid: 'owner-uid', principalName: 'Ada Owner', staffId: 'worker-1', staffUid: 'worker-uid', staffName: 'Bola Worker', inviteId: 'inv-1', createdAt: '2030-01-01T00:00:00.000Z',
});

const start = async (who, { url = '/', nav } = {}) => {
  world.session = who;
  window.history.pushState({}, '', url);
  const { default: App } = await import('./App');
  const view = render(<App />);
  if (nav) {
    await screen.findByRole('main', {}, { timeout: 8000 });
    await userEvent.setup().click(await screen.findByRole('button', { name: new RegExp(`^${nav}\\b`) }));
  }
  return view;
};
const adapterOf = async () => (await import('./lib/cloudAdapter')).sharedAdapter;

describe('Field workers joining a team with their own accounts', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('MODE', 'production');
    window.localStorage.clear();
    (await import('./lib/cloudAdapter')).sharedAdapter.reset();
    world.listings = [{
      id: 'L-A', name: 'Garden Flat', type: 'Apartment', location: 'Lekki', rate: 50000, currency: 'NGN', occ: '0%', ownerId: 'owner-1', agentId: '', published: true, photos: [], cleaningFee: 0, minNights: 1,
    }];
    world.users = [
      { uid: 'owner-uid', role: 'owner', profileId: 'owner-1', name: 'Ada Owner' },
      { uid: 'agent-uid', role: 'agent', profileId: 'agent-1', name: 'Tolu Agent' },
      { uid: 'worker-uid', role: 'field', profileId: 'worker-1', name: 'Bola Worker' },
    ];
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.pushState({}, '', '/');
  });

  it('lets an owner make an invite link that is stored for them', async () => {
    const adapter = await adapterOf();
    const user = userEvent.setup();
    await start(OWNER, { nav: 'Field team' });
    await user.type(await screen.findByLabelText(/Who is this for/, {}, { timeout: 8000 }), 'Bola');
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    const link = await screen.findByLabelText('Invite link', {}, { timeout: 5000 });
    expect(link.value).toMatch(/\?invite=token-inv-1-/);
    const [saved] = Object.values(adapter.dump('invites'));
    expect(saved).toMatchObject({ inviterRole: 'owner', inviterId: 'owner-1', label: 'Bola', status: 'pending' });
    expect(link.value.endsWith(saved.token)).toBe(true);
    expect(await screen.findByText('Waiting to join')).toBeTruthy();
  }, 60000);

  it('shows a signed-out worker who invited them and asks for an on-site account, nothing else', async () => {
    (await adapterOf()).seed('invites', 'inv-1', waitingInvite({ roleTitle: 'Cleaner' }));
    await start(null, { url: `/?invite=${TOKEN}` });
    expect(await screen.findByText('Create your account', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/Ada Owner invited you to join their team as Cleaner/);
    expect(screen.queryByText('Role')).toBeNull(); // the account type is fixed to on-site worker
    expect(screen.getByRole('checkbox', { name: /I agree/ })).toBeTruthy();
  }, 60000);

  it('lets a signed-in on-site worker join, links them to the owner, and uses up the invite', async () => {
    const adapter = await adapterOf();
    adapter.seed('invites', 'inv-1', waitingInvite());
    const user = userEvent.setup();
    await start(WORKER, { url: `/?invite=${TOKEN}` });
    expect(await screen.findByRole('heading', { name: 'Join Ada Owner’s team' }, { timeout: 8000 })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Join the team' }));
    await waitFor(() => expect(Object.keys(adapter.dump('fieldLinks'))).toEqual(['owner_owner-1_worker-1']));
    expect(adapter.dump('fieldLinks')['owner_owner-1_worker-1']).toMatchObject({
      principalRole: 'owner', principalId: 'owner-1', principalName: 'Ada Owner', staffId: 'worker-1', staffName: 'Bola Worker',
    });
    expect(adapter.dump('invites')['inv-1']).toMatchObject({ status: 'accepted', acceptedBy: 'worker-1' });
    await waitFor(() => expect(window.location.search).not.toContain('invite='));
    expect(await screen.findByRole('main', {}, { timeout: 8000 })).toBeTruthy();
  }, 60000);

  it('will not let the same link be used twice', async () => {
    const adapter = await adapterOf();
    adapter.seed('invites', 'inv-1', waitingInvite({ status: 'accepted' }));
    await start(WORKER, { url: `/?invite=${TOKEN}` });
    expect(await screen.findByRole('heading', { name: 'This invite can’t be used' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/already been used/);
    expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull();
  }, 60000);

  it.each([
    ['cancelled', { status: 'revoked' }, /cancelled/],
    ['expired', { expiresAt: '2000-01-01T00:00:00.000Z' }, /expired/],
  ])('explains a %s invite', async (name, overrides, message) => {
    (await adapterOf()).seed('invites', 'inv-1', waitingInvite(overrides));
    await start(WORKER, { url: `/?invite=${TOKEN}` });
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(message), { timeout: 8000 });
  }, 60000);

  it('says so when the link is not an invite at all', async () => {
    await start(WORKER, { url: '/?invite=not-a-real-token-at-all-12345' });
    expect(await screen.findByRole('heading', { name: 'This invite link is not valid' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/not valid/);
  }, 60000);

  it('asks an owner or agent who opens a worker invite to use an on-site account instead', async () => {
    (await adapterOf()).seed('invites', 'inv-1', waitingInvite());
    for (const who of [AGENT, OWNER]) {
      vi.resetModules();
      const { unmount } = await start(who, { url: `/?invite=${TOKEN}` });
      expect(await screen.findByRole('heading', { name: 'This invite is for an on-site worker account' }, { timeout: 8000 })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
      unmount();
    }
  }, 60000);

  it('shows the owner who joined, and lets them remove that worker', async () => {
    const adapter = await adapterOf();
    adapter.seed('invites', 'inv-1', waitingInvite({ status: 'accepted' }));
    adapter.seed('fieldLinks', 'owner_owner-1_worker-1', teamLink());
    const user = userEvent.setup();
    await start(OWNER, { nav: 'Field team' });
    expect(await screen.findByText('Bola Worker', {}, { timeout: 8000 })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove Bola Worker from my team' }));
    await waitFor(() => expect(adapter.dump('fieldLinks')).toEqual({}));
    await waitFor(() => expect(document.querySelector('.app-status')?.textContent).toMatch(/Removed from your team/));
  }, 60000);

  it('shows a worker only the teams they joined', async () => {
    const adapter = await adapterOf();
    adapter.seed('fieldLinks', 'owner_owner-1_worker-1', teamLink());
    adapter.seed('fieldLinks', 'owner_owner-9_someone-else', { ...teamLink(), principalId: 'owner-9', staffId: 'someone-else', staffName: 'Someone Else' });
    await start(WORKER, {});
    await screen.findByRole('main', {}, { timeout: 8000 });
    await waitFor(() => expect(document.body.textContent).not.toContain('Someone Else'));
  }, 60000);

  it('lets a worker leave a team, from their Settings', async () => {
    const adapter = await adapterOf();
    adapter.seed('fieldLinks', 'owner_owner-1_worker-1', teamLink());
    const user = userEvent.setup();
    await start(WORKER, { nav: 'Settings' });
    await user.click(await screen.findByRole('button', { name: 'Leave Ada Owner’s team' }, { timeout: 8000 }));
    await user.click(screen.getByRole('button', { name: 'Confirm leaving Ada Owner’s team' }));
    await waitFor(() => expect(adapter.dump('fieldLinks')).toEqual({}));
    await waitFor(() => expect(document.querySelector('.app-status')?.textContent).toBe('You left the team.'));
  }, 60000);
});
