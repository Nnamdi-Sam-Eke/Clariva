import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  diffRecords, sameRecord, stripUndefined, useRemoteCollection, useSyncedCollection,
} from './cloudStore';
import { createMemoryAdapter } from './memoryAdapter';

const isLinkList = (value) => Array.isArray(value) && value.every((link) => typeof link.id === 'string' && typeof link.ownerId === 'string');
const link = (id, ownerId, agentId, extra = {}) => ({
  id, ownerId, agentId, status: 'pending', createdAt: `2030-01-0${id.slice(-1)}T00:00:00.000Z`, ...extra,
});

describe('record helpers', () => {
  it('compares records ignoring key order', () => {
    expect(sameRecord({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
    expect(sameRecord({ a: 1 }, { a: 2 })).toBe(false);
  });

  it('works out what was added, changed and removed', () => {
    const before = [link('L1', 'O1', 'A1'), link('L2', 'O1', 'A2'), link('L3', 'O2', 'A1')];
    const after = [link('L1', 'O1', 'A1'), link('L2', 'O1', 'A2', { status: 'active' }), link('L4', 'O3', 'A1')];
    const { set, remove } = diffRecords(before, after);
    expect(set.map((record) => record.id)).toEqual(['L2', 'L4']);
    expect(remove).toEqual(['L3']);
    expect(diffRecords(before, [...before])).toEqual({ set: [], remove: [] });
    expect(diffRecords(undefined, undefined)).toEqual({ set: [], remove: [] });
  });

  it('drops undefined values, which Firestore refuses', () => {
    expect(stripUndefined({ a: 1, b: undefined, c: { d: undefined, e: [1, undefined, { f: undefined, g: 2 }] } }))
      .toEqual({ a: 1, c: { e: [1, undefined, { g: 2 }] } });
  });
});

describe('createMemoryAdapter', () => {
  it('can be reset between tests', async () => {
    const adapter = createMemoryAdapter();
    adapter.seed('agentLinks', 'L1', { ownerId: 'O1' });
    adapter.subscribe('agentLinks', [['ownerId', '==', 'O1']], () => {});
    adapter.failNextWrite();
    adapter.reset();
    expect(adapter.dump('agentLinks')).toEqual({});
    expect(adapter.listenerCount()).toBe(0);
    await expect(adapter.commit('agentLinks', { set: [{ id: 'L2', data: { ownerId: 'O1' } }], remove: [] })).resolves.toBeUndefined();
  });

  it('only answers scoped queries and filters by them', async () => {
    const adapter = createMemoryAdapter();
    adapter.seed('agentLinks', 'L1', { ownerId: 'O1', agentId: 'A1' });
    adapter.seed('agentLinks', 'L2', { ownerId: 'O2', agentId: 'A1' });
    const seen = [];
    adapter.subscribe('agentLinks', [['ownerId', '==', 'O1']], (docs) => seen.push(docs.map((d) => d.id)));
    const refused = vi.fn();
    adapter.subscribe('agentLinks', [], () => {}, refused);
    await waitFor(() => expect(seen.at(-1)).toEqual(['L1']));
    await waitFor(() => expect(refused).toHaveBeenCalled());
    expect(refused.mock.calls[0][0].message).toMatch(/unscoped/);
  });
});

describe('useRemoteCollection', () => {
  let adapter;
  const render = (props = {}) => renderHook((current) => useRemoteCollection({
    enabled: true, adapter, collection: 'agentLinks', scopes: [[['ownerId', '==', 'O1']]], validate: isLinkList, ...current,
  }), { initialProps: props });
  beforeEach(() => { adapter = createMemoryAdapter(); });

  it('is not ready until the first snapshot arrives, then lists the records in creation order', async () => {
    adapter.seed('agentLinks', 'L2', link('L2', 'O1', 'A2'));
    adapter.seed('agentLinks', 'L1', link('L1', 'O1', 'A1'));
    const { result } = render();
    expect(result.current[3]).toBe(false);
    await waitFor(() => expect(result.current[3]).toBe(true));
    expect(result.current[0].map((record) => record.id)).toEqual(['L1', 'L2']);
    expect(result.current[2]).toBe('');
  });

  it('merges several scopes into one list without duplicates', async () => {
    adapter.seed('agentLinks', 'L1', link('L1', 'O1', 'A1'));
    adapter.seed('agentLinks', 'L2', link('L2', 'O9', 'A1'));
    adapter.seed('agentLinks', 'L3', link('L3', 'O9', 'A7'));
    const { result } = render({ scopes: [[['ownerId', '==', 'O1']], [['agentId', '==', 'A1']]] });
    await waitFor(() => expect(result.current[3]).toBe(true));
    expect(result.current[0].map((record) => record.id)).toEqual(['L1', 'L2']);
  });

  it('writes only what changed, immediately in the list and then to storage', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current[3]).toBe(true));
    act(() => result.current[1]((previous) => [...previous, link('L1', 'O1', 'A1')]));
    expect(result.current[0]).toHaveLength(1);
    await waitFor(() => expect(Object.keys(adapter.dump('agentLinks'))).toEqual(['L1']));
    expect(adapter.dump('agentLinks').L1).not.toHaveProperty('id');

    act(() => result.current[1]((previous) => previous.map((record) => ({ ...record, status: 'active' }))));
    await waitFor(() => expect(adapter.dump('agentLinks').L1.status).toBe('active'));

    act(() => result.current[1]((previous) => previous.filter((record) => record.id !== 'L1')));
    await waitFor(() => expect(adapter.dump('agentLinks')).toEqual({}));
    expect(result.current[0]).toEqual([]);
  });

  it('puts the list back and reports an error when a write fails', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current[3]).toBe(true));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    adapter.failNextWrite();
    act(() => result.current[1]([link('L1', 'O1', 'A1')]));
    expect(result.current[0]).toHaveLength(1);
    await waitFor(() => expect(result.current[0]).toEqual([]));
    expect(result.current[2]).toMatch(/could not be saved/);
    expect(adapter.dump('agentLinks')).toEqual({});
    quiet.mockRestore();
  });

  it('skips records that fail validation and says so', async () => {
    adapter.seed('agentLinks', 'L1', link('L1', 'O1', 'A1'));
    adapter.seed('agentLinks', 'L2', { ownerId: 42, agentId: 'A1' });
    const { result } = render({ scopes: [[['agentId', '==', 'A1']]] });
    await waitFor(() => expect(result.current[3]).toBe(true));
    expect(result.current[0].map((record) => record.id)).toEqual(['L1']);
    expect(result.current[2]).toMatch(/skipped/);
  });

  it('does nothing when switched off, and with no scopes is simply empty', async () => {
    const subscribe = vi.spyOn(adapter, 'subscribe');
    const off = render({ enabled: false });
    expect(off.result.current).toEqual([[], expect.any(Function), '', true]);
    act(() => off.result.current[1]([link('L1', 'O1', 'A1')]));
    expect(adapter.dump('agentLinks')).toEqual({});
    const none = render({ scopes: [] });
    await waitFor(() => expect(none.result.current[3]).toBe(true));
    expect(none.result.current[0]).toEqual([]);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('follows a change of scope and stops listening on unmount', async () => {
    adapter.seed('agentLinks', 'L1', link('L1', 'O1', 'A1'));
    adapter.seed('agentLinks', 'L2', link('L2', 'O2', 'A2'));
    const { result, rerender, unmount } = render();
    await waitFor(() => expect(result.current[0].map((r) => r.id)).toEqual(['L1']));
    rerender({ scopes: [[['ownerId', '==', 'O2']]] });
    await waitFor(() => expect(result.current[0].map((r) => r.id)).toEqual(['L2']));
    expect(adapter.listenerCount()).toBe(1);
    unmount();
    expect(adapter.listenerCount()).toBe(0);
  });

  it('shows a readable error when reading is refused', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refusing = { subscribe: (name, scope, onDocs, onError) => { queueMicrotask(() => onError(new Error('denied'))); return () => {}; }, commit: async () => {} };
    const { result } = render({ adapter: refusing });
    await waitFor(() => expect(result.current[3]).toBe(true));
    expect(result.current[2]).toMatch(/could not be loaded/);
    quiet.mockRestore();
  });
});

describe('two people sharing one store', () => {
  it('lets an owner and an agent on separate devices see and update the same link, and nobody else', async () => {
    const adapter = createMemoryAdapter();
    const as = (scopes) => renderHook(() => useRemoteCollection({
      enabled: true, adapter, collection: 'agentLinks', scopes, validate: isLinkList,
    }));
    const owner = as([[['ownerId', '==', 'O1']]]);
    const agent = as([[['agentId', '==', 'A1']]]);
    const stranger = as([[['ownerId', '==', 'O9']], [['agentId', '==', 'A9']]]);
    await waitFor(() => expect([owner, agent, stranger].every((view) => view.result.current[3])).toBe(true));

    // The owner asks the agent to manage a property.
    act(() => owner.result.current[1]((previous) => [...previous, link('L1', 'O1', 'A1', { listingIds: ['LST1'] })]));
    await waitFor(() => expect(agent.result.current[0]).toHaveLength(1));
    expect(agent.result.current[0][0]).toMatchObject({ id: 'L1', status: 'pending', listingIds: ['LST1'] });

    // The agent accepts; the owner sees it without reloading.
    act(() => agent.result.current[1]((previous) => previous.map((record) => ({ ...record, status: 'active' }))));
    await waitFor(() => expect(owner.result.current[0][0].status).toBe('active'));

    // Someone unrelated sees nothing.
    expect(stranger.result.current[0]).toEqual([]);
  });
});

describe('useSyncedCollection', () => {
  beforeEach(() => window.localStorage.clear());

  it('is plain local storage when switched off (the offline demo)', () => {
    const adapter = createMemoryAdapter();
    const commit = vi.spyOn(adapter, 'commit');
    const { result } = renderHook(() => useSyncedCollection('clariva.test-links.v1', [], isLinkList, {
      enabled: false, adapter, collection: 'agentLinks', scopes: [[['ownerId', '==', 'O1']]],
    }));
    expect(result.current[3]).toBe(true);
    act(() => result.current[1]([link('L1', 'O1', 'A1')]));
    expect(result.current[0]).toHaveLength(1);
    expect(JSON.parse(window.localStorage.getItem('clariva.test-links.v1'))).toHaveLength(1);
    expect(commit).not.toHaveBeenCalled();
  });

  it('uses the cloud when switched on, and never writes signed-in data to the browser', async () => {
    const adapter = createMemoryAdapter();
    const { result } = renderHook(() => useSyncedCollection('clariva.test-links.v1', [], isLinkList, {
      enabled: true, adapter, collection: 'agentLinks', scopes: [[['ownerId', '==', 'O1']]],
    }));
    await waitFor(() => expect(result.current[3]).toBe(true));
    act(() => result.current[1]([link('L1', 'O1', 'A1')]));
    await waitFor(() => expect(Object.keys(adapter.dump('agentLinks'))).toEqual(['L1']));
    expect(window.localStorage.getItem('clariva.test-links.v1')).toBeNull();
  });
});
