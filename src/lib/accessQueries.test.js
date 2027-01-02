import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The questions the app asks Firestore, per role, now that the security rules only answer questions that say who
 * they are for. If a role's query changes, the rules for it must change too.
 */
const fire = vi.hoisted(() => ({
  listeners: [],
  writes: [],
  docs: new Map(),
  lists: new Map(),
  callable: { data: {} },
  calls: [],
}));

vi.mock('firebase/firestore', () => ({
  collection: (db, name) => ({ collection: name }),
  doc: (db, name, id) => ({ doc: `${name}/${id}` }),
  query: (base, ...clauses) => ({ base, clauses }),
  where: (field, op, value) => ({ field, op, value }),
  orderBy: () => ({}),
  limit: () => ({}),
  serverTimestamp: () => 'SERVER_TIME',
  onSnapshot: (q, next, error) => { fire.listeners.push({ q, next, error }); return vi.fn(); },
  getDoc: async (ref) => ({ exists: () => fire.docs.has(ref.doc), id: ref.doc.split('/')[1], data: () => fire.docs.get(ref.doc) }),
  getDocs: async (q) => {
    const rows = fire.lists.get(JSON.stringify(q)) || [];
    return { docs: rows.map(([id, data]) => ({ id, data: () => data })) };
  },
  setDoc: async (ref, data, options) => { fire.writes.push({ path: ref.doc, data, options }); },
  updateDoc: async () => {},
  addDoc: async () => ({ id: 'x' }),
  deleteDoc: async () => {},
  writeBatch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }),
  runTransaction: async () => {},
  Timestamp: {},
}));
vi.mock('./sparkDirectApi', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getFieldWorkspaceDirect: async () => {
      fire.calls.push(['getFieldWorkspaceDirect', undefined]);
      return fire.callable.data;
    },
  };
});
vi.mock('./firebase', () => ({
  auth: {}, db: {},
}));

import {
  findUserByProfileId, listAccountsByRole, syncPublicProfile, upsertUserProfile, watchWorkspaceListings, watchWorkspaceReservations,
} from './firestoreApi';

const where = (field, op, value) => ({ field, op, value });
const shape = (listener) => ({ collection: listener.q.base.collection, clauses: listener.q.clauses });

beforeEach(() => {
  fire.listeners.length = 0;
  fire.writes.length = 0;
  fire.docs.clear();
  fire.lists.clear();
  fire.calls.length = 0;
  fire.callable = { data: {} };
});

describe('what each role asks for', () => {
  it('lists only the properties a person may read', () => {
    watchWorkspaceListings({ role: 'owner', profileId: 'owner-1', onChange: vi.fn(), onError: vi.fn() });
    watchWorkspaceListings({ role: 'client', profileId: 'guest-1', onChange: vi.fn(), onError: vi.fn() });
    watchWorkspaceListings({ role: 'agent', profileId: 'agent-1', onChange: vi.fn(), onError: vi.fn() });
    expect(fire.listeners.map(shape)).toEqual([
      { collection: 'listings', clauses: [where('ownerId', '==', 'owner-1')] },
      { collection: 'listings', clauses: [where('published', '==', true)] },
      { collection: 'listings', clauses: [where('agentId', '==', 'agent-1')] },
      { collection: 'listings', clauses: [where('partnerOpen', '==', true), where('published', '==', true)] },
    ]);
  });

  it('lists only the stays a person may read', () => {
    watchWorkspaceReservations({ role: 'owner', profileId: 'owner-1', onChange: vi.fn(), onError: vi.fn() });
    watchWorkspaceReservations({ role: 'client', profileId: 'guest-1', onChange: vi.fn(), onError: vi.fn() });
    watchWorkspaceReservations({ role: 'agent', profileId: 'agent-1', onChange: vi.fn(), onError: vi.fn() });
    expect(fire.listeners.map(shape)).toEqual([
      { collection: 'reservations', clauses: [where('ownerId', '==', 'owner-1')] },
      { collection: 'reservations', clauses: [where('guestId', '==', 'guest-1')] },
      { collection: 'reservations', clauses: [where('agentId', '==', 'agent-1')] },
      { collection: 'reservations', clauses: [where('partnerAgentId', '==', 'agent-1')] },
    ]);
  });

  it('never makes an unscoped read of listings or stays for any role', () => {
    ['owner', 'client', 'agent', 'subagent'].forEach((role) => {
      watchWorkspaceListings({ role, profileId: 'x', onChange: vi.fn(), onError: vi.fn() });
      watchWorkspaceReservations({ role, profileId: 'x', onChange: vi.fn(), onError: vi.fn() });
    });
    fire.listeners.forEach((listener) => expect(listener.q.clauses.length).toBeGreaterThan(0));
  });

  it('merges an agent’s two lists into one for the screens', () => {
    const onChange = vi.fn();
    watchWorkspaceListings({ role: 'agent', profileId: 'agent-1', onChange, onError: vi.fn() });
    const row = (id, data) => ({ docs: [{ id, data: () => data }] });
    fire.listeners[0].next(row('L1', { name: 'Mine', agentId: 'agent-1' }));
    fire.listeners[1].next(row('L2', { name: 'Open to partners', partnerOpen: true }));
    expect(onChange).toHaveBeenCalledWith([
      { id: 'L1', name: 'Mine', agentId: 'agent-1' },
      { id: 'L2', name: 'Open to partners', partnerOpen: true },
    ]);
  });

  it('loads a field worker’s team via getFieldWorkspaceDirect and shares one call across both screens', async () => {
    fire.callable = {
      data: {
        listings: [{ id: 'L1', name: 'Garden Flat' }],
        reservations: [{ id: 'R1', listingId: 'L1', in: '2030-01-01', out: '2030-01-03', status: 'confirmed', tasks: [] }],
      },
    };
    const listings = vi.fn();
    const stays = vi.fn();
    const stopA = watchWorkspaceListings({ role: 'field', profileId: 'worker-1', onChange: listings, onError: vi.fn() });
    const stopB = watchWorkspaceReservations({ role: 'field', profileId: 'worker-1', onChange: stays, onError: vi.fn() });
    await vi.waitFor(() => expect(listings).toHaveBeenCalled());
    await vi.waitFor(() => expect(stays).toHaveBeenCalled());
    expect(fire.listeners).toHaveLength(0);
    expect(fire.calls).toEqual([['getFieldWorkspaceDirect', undefined]]); // both screens share one call
    expect(listings.mock.calls[0][0]).toEqual([{ id: 'L1', name: 'Garden Flat' }]);
    expect(stays.mock.calls[0][0][0]).toMatchObject({ id: 'R1', listing: 'L1', in: '2030-01-01', status: 'confirmed' });
    stopA();
    stopB();
  });
});

describe('public profiles', () => {
  const account = (overrides = {}) => ({
    role: 'agent', agentProfileId: 'agent-1', name: 'Tolu Agent', email: 'tolu@private.test', bio: 'Ten years in Lagos', location: 'Lekki', photoURL: 'https://x.test/a.png', createdAt: 'x', ...overrides,
  });

  it('copies only the public part of an account, never the email', async () => {
    fire.docs.set('users/agent-uid', account());
    await syncPublicProfile('agent-uid');
    expect(fire.writes).toHaveLength(1);
    expect(fire.writes[0].path).toBe('publicProfiles/agent-uid');
    expect(fire.writes[0].data).toEqual({
      role: 'agent', profileId: 'agent-1', name: 'Tolu Agent', location: 'Lekki', bio: 'Ten years in Lagos', photoURL: 'https://x.test/a.png', updatedAt: 'SERVER_TIME',
    });
    expect(JSON.stringify(fire.writes)).not.toContain('tolu@private.test');
  });

  it('uses the right profile id for each kind of account', async () => {
    const cases = [
      [{ role: 'owner', ownerProfileId: 'owner-9', agentProfileId: undefined }, 'owner-9'],
      [{ role: 'subagent', agentProfileId: 'sub-1' }, 'sub-1'],
      [{ role: 'field', fieldProfileId: 'field-1', agentProfileId: undefined }, 'field-1'],
      [{ role: 'client', guestProfileId: 'guest-1', agentProfileId: undefined }, 'guest-1'],
      [{ role: 'client', agentProfileId: undefined }, 'any-uid'],
    ];
    for (const [overrides, expected] of cases) {
      fire.docs.set('users/any-uid', account(overrides));
      fire.writes.length = 0;
      // eslint-disable-next-line no-await-in-loop
      await syncPublicProfile('any-uid');
      expect(fire.writes[0].data.profileId).toBe(expected);
    }
  });

  it('trims long text to what the rules allow, and does nothing for a missing or odd account', async () => {
    fire.docs.set('users/u1', account({ name: 'n'.repeat(500), bio: 'b'.repeat(5000), location: 'l'.repeat(500), photoURL: 'p'.repeat(2000) }));
    await syncPublicProfile('u1');
    const data = fire.writes[0].data;
    expect([data.name.length, data.bio.length, data.location.length, data.photoURL.length]).toEqual([120, 1000, 120, 600]);
    fire.writes.length = 0;
    await syncPublicProfile('nobody');
    fire.docs.set('users/odd', account({ role: 'admin' }));
    await syncPublicProfile('odd');
    expect(fire.writes).toEqual([]);
    fire.docs.set('users/blank', account({ name: undefined, bio: undefined, location: undefined, photoURL: undefined }));
    await syncPublicProfile('blank');
    expect(fire.writes[0].data).toMatchObject({ name: 'Unnamed', bio: '', location: '', photoURL: '' });
  });

  it('refreshes the public profile whenever an account is saved, and survives that failing', async () => {
    fire.docs.set('users/agent-uid', account());
    await upsertUserProfile('agent-uid', { bio: 'New bio' });
    expect(fire.writes.map((write) => write.path)).toEqual(['users/agent-uid', 'publicProfiles/agent-uid']);
    expect(fire.writes[0].options).toEqual({ merge: true });

    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    fire.docs.clear();
    fire.writes.length = 0;
    await expect(upsertUserProfile('ghost', { bio: 'x' })).resolves.toBeUndefined();
    expect(fire.writes.map((write) => write.path)).toEqual(['users/ghost']);
    quiet.mockRestore();
  });

  it('finds people in public profiles, by role, and never reads accounts', async () => {
    const q = (id) => JSON.stringify({ base: { collection: 'publicProfiles' }, clauses: [where('profileId', '==', id)] });
    fire.lists.set(q('agent-1'), [['agent-uid', { role: 'agent', profileId: 'agent-1', name: 'Tolu' }]]);
    expect(await findUserByProfileId('agent', 'agent-1')).toEqual({ uid: 'agent-uid', role: 'agent', profileId: 'agent-1', name: 'Tolu' });
    fire.lists.set(q('guest-1'), [['x', { role: 'agent', profileId: 'guest-1', name: 'Wrong kind' }]]);
    expect(await findUserByProfileId('client', 'guest-1')).toBeNull();
    fire.docs.set('publicProfiles/guest-2', { role: 'client', profileId: 'guest-2', name: 'Chidi' });
    expect(await findUserByProfileId('client', 'guest-2')).toEqual({ uid: 'guest-2', role: 'client', profileId: 'guest-2', name: 'Chidi' });
    expect(await findUserByProfileId('agent', '')).toBeNull();
  });

  it('lists agents and owners from public profiles, without emails', async () => {
    const q = (role) => JSON.stringify({ base: { collection: 'publicProfiles' }, clauses: [where('role', '==', role)] });
    fire.lists.set(q('agent'), [['a-uid', { role: 'agent', profileId: 'agent-1', name: 'Tolu', location: 'Lekki', bio: 'Hi', photoURL: '' }]]);
    expect(await listAccountsByRole('agent')).toEqual([{
      id: 'agent-1', uid: 'a-uid', name: 'Tolu', role: 'Agent', location: 'Lekki', bio: 'Hi', photoURL: '',
    }]);
    await expect(listAccountsByRole('client')).rejects.toThrow(/Only agent and owner/);
  });
});
