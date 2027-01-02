import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  store: new Map(),
  deleteUserImpl: vi.fn(async () => {}),
}));

vi.mock('./firebase', () => ({
  auth: { currentUser: { uid: 'uid-field-1', displayName: 'Bisi Cleaner' } },
  db: { __mock: true },
}));

vi.mock('firebase/auth', () => ({
  deleteUser: (...args) => state.deleteUserImpl(...args),
}));

vi.mock('firebase/firestore', () => {
  const pathKey = (ref) => ref.path;
  const doc = (_db, col, id) => ({ col, id, path: `${col}/${id}` });
  const collection = (_db, col) => ({ col });
  const where = (field, op, value) => ({ field, op, value });
  const query = (colRef, ...filters) => ({ col: colRef.col, filters });
  const serverTimestamp = () => 'SERVER_TS';
  const getDoc = async (ref) => {
    const data = state.store.get(pathKey(ref));
    return { id: ref.id, exists: () => data !== undefined, data: () => data };
  };
  const getDocs = async (q) => {
    const docs = [];
    for (const [k, v] of state.store.entries()) {
      if (!k.startsWith(`${q.col}/`)) continue;
      if (q.filters.every((f) => f.op === '==' && v?.[f.field] === f.value)) {
        const id = k.split('/').slice(1).join('/');
        docs.push({ id, data: () => v, ref: doc(null, q.col, id) });
      }
    }
    return { empty: docs.length === 0, docs };
  };
  const setDoc = async (ref, data) => { state.store.set(pathKey(ref), { ...data }); };
  const deleteDoc = async (ref) => { state.store.delete(pathKey(ref)); };
  const addDoc = async () => ({ id: 'auto' });
  const updateDoc = async () => {};
  const runTransaction = async () => {};
  const writeBatch = () => ({ set: vi.fn(), delete: vi.fn(), commit: vi.fn() });

  return {
    addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction,
    serverTimestamp, setDoc, updateDoc, where, writeBatch,
  };
});

import { deleteMyAccountDirect, getFieldWorkspaceDirect } from './sparkDirectApi';

describe('Spark field workspace and account deletion', () => {
  beforeEach(() => {
    state.store.clear();
    state.deleteUserImpl.mockReset();
    state.deleteUserImpl.mockResolvedValue(undefined);
    state.store.set('users/uid-field-1', { role: 'field', fieldProfileId: 'F1', name: 'Bisi' });
    state.store.set('publicProfiles/uid-field-1', { role: 'field', profileId: 'F1', name: 'Bisi', bio: 'Lead cleaner', location: 'Lagos', photoURL: '' });
    state.store.set('userSettings/uid-field-1', { notifPrefsMap: {} });
  });

  it('loads only linked teams homes and scrubs guest PII from reservations', async () => {
    state.store.set('fieldLinks/owner_O1_F1', { principalRole: 'owner', principalId: 'O1', staffId: 'F1' });
    state.store.set('listings/L1', { name: 'Villa Lagos', ownerId: 'O1', agentId: 'A1', rate: 250 });
    state.store.set('listings/L2', { name: 'Unlinked Home', ownerId: 'O9', agentId: 'A9', rate: 190 });
    state.store.set('reservations/R1', {
      listingId: 'L1', ownerId: 'O1', agentId: 'A1', guestId: 'G1', guestName: 'Sarah Johnson',
      request: 'Secret late check-in note', paid: 500, in: '2027-02-01', out: '2027-02-04', status: 'confirmed',
      tasks: [{ t: 'Turnover clean', done: false }],
    });

    const ws = await getFieldWorkspaceDirect('F1');
    expect(ws.listings.map((l) => l.id)).toEqual(['L1']);
    expect(ws.reservations).toHaveLength(1);
    expect(ws.reservations[0]).toMatchObject({ id: 'R1', listing: 'L1', in: '2027-02-01', out: '2027-02-04' });
    expect(ws.reservations[0].guestName).toBeUndefined();
    expect(ws.reservations[0].guestId).toBeUndefined();
    expect(ws.reservations[0].request).toBeUndefined();
    expect(ws.reservations[0].paid).toBeUndefined();
  });

  it('cleans up userSettings, scrubs publicProfiles, and maps requires-recent-login cleanly', async () => {
    await deleteMyAccountDirect();
    expect(state.store.has('userSettings/uid-field-1')).toBe(false);
    expect(state.store.get('publicProfiles/uid-field-1').name).toBe('Deleted user');
    expect(state.deleteUserImpl).toHaveBeenCalledTimes(1);

    state.deleteUserImpl.mockRejectedValueOnce({ code: 'auth/requires-recent-login' });
    await expect(deleteMyAccountDirect()).rejects.toThrow(/sign out, sign back in/i);
  });
});
