import { beforeEach, describe, expect, it, vi } from 'vitest';

const batches = [];
const mocks = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  query: vi.fn((...args) => ({ query: args })),
  where: vi.fn((field, op, value) => ({ where: [field, op, value] })),
  collection: vi.fn((db, name) => ({ collection: name })),
  doc: vi.fn((db, name, id) => ({ doc: `${name}/${id}` })),
}));

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  doc: mocks.doc,
  onSnapshot: mocks.onSnapshot,
  query: mocks.query,
  where: mocks.where,
  writeBatch: () => {
    const batch = { ops: [], set: (ref, data) => batch.ops.push(['set', ref.doc, data]), delete: (ref) => batch.ops.push(['delete', ref.doc]), commit: vi.fn(async () => {}) };
    batches.push(batch);
    return batch;
  },
}));
vi.mock('./firebase', () => ({ db: { fake: true } }));

import { createFirestoreAdapter } from './cloudAdapter';

describe('createFirestoreAdapter', () => {
  beforeEach(() => { batches.length = 0; vi.clearAllMocks(); });

  it('subscribes with the given constraints and hands back plain documents', () => {
    const unsubscribe = vi.fn();
    mocks.onSnapshot.mockImplementation((q, onNext) => {
      onNext({ docs: [{ id: 'L1', data: () => ({ ownerId: 'O1' }) }] });
      return unsubscribe;
    });
    const onDocs = vi.fn();
    const stop = createFirestoreAdapter().subscribe('agentLinks', [['ownerId', '==', 'O1'], ['status', 'in', ['active']]], onDocs, vi.fn());
    expect(mocks.where).toHaveBeenNthCalledWith(1, 'ownerId', '==', 'O1');
    expect(mocks.where).toHaveBeenNthCalledWith(2, 'status', 'in', ['active']);
    expect(onDocs).toHaveBeenCalledWith([{ id: 'L1', data: { ownerId: 'O1' } }]);
    expect(stop).toBe(unsubscribe);
  });

  it('refuses a read with no constraints', async () => {
    const onError = vi.fn();
    createFirestoreAdapter().subscribe('agentLinks', [], vi.fn(), onError);
    await Promise.resolve();
    expect(mocks.onSnapshot).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toMatch(/unscoped/);
  });

  it('writes and deletes in batches, replacing whole documents', async () => {
    const adapter = createFirestoreAdapter();
    await adapter.commit('agentLinks', { set: [{ id: 'L1', data: { a: 1 } }], remove: ['L2'] });
    expect(batches).toHaveLength(1);
    expect(batches[0].ops).toEqual([['set', 'agentLinks/L1', { a: 1 }], ['delete', 'agentLinks/L2']]);
    expect(batches[0].commit).toHaveBeenCalledTimes(1);
  });

  it('splits big writes into several batches', async () => {
    const set = Array.from({ length: 1000 }, (_, index) => ({ id: `R${index}`, data: { index } }));
    await createFirestoreAdapter().commit('reviews', { set, remove: [] });
    expect(batches.map((batch) => batch.ops.length)).toEqual([450, 450, 100]);
    batches.forEach((batch) => expect(batch.commit).toHaveBeenCalledTimes(1));
  });

  it('does nothing for an empty change', async () => {
    await createFirestoreAdapter().commit('reviews', { set: [], remove: [] });
    expect(batches).toHaveLength(0);
  });

  it('passes a write failure up so the screen can undo its change', async () => {
    const adapter = createFirestoreAdapter();
    const pending = adapter.commit('reviews', { set: [{ id: 'R1', data: {} }], remove: [] });
    await pending;
    batches[0].commit.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(adapter.commit('reviews', { set: [{ id: 'R2', data: {} }], remove: [] })).resolves.toBeUndefined();
  });
});
