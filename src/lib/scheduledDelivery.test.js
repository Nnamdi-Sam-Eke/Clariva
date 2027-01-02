import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map();

vi.mock('./firebase', () => ({
  auth: { currentUser: { uid: 'uid-owner-1', displayName: 'Adaeze' } },
  db: { __mock: true },
}));

vi.mock('firebase/auth', () => ({
  deleteUser: vi.fn(),
}));

vi.mock('firebase/firestore', () => {
  const pathKey = (ref) => ref.path;
  const doc = (_db, col, id) => ({ col, id, path: `${col}/${id}` });
  const collection = (_db, col) => ({ col });
  const where = (field, op, value) => ({ field, op, value });
  const query = (colRef, ...filters) => ({ col: colRef.col, filters });
  const serverTimestamp = () => 'SERVER_TS';
  const getDoc = async (ref) => {
    const data = store.get(pathKey(ref));
    return { id: ref.id, exists: () => data !== undefined, data: () => data };
  };
  const getDocs = async (q) => {
    const docs = [];
    for (const [k, v] of store.entries()) {
      if (!k.startsWith(`${q.col}/`)) continue;
      if (q.filters.every((f) => f.op === '==' && v?.[f.field] === f.value)) {
        const id = k.split('/').slice(1).join('/');
        docs.push({ id, data: () => v, ref: doc(null, q.col, id) });
      }
    }
    return { empty: docs.length === 0, docs };
  };
  const setDoc = async (ref, data, opts) => {
    if (opts?.merge && store.has(pathKey(ref))) {
      store.set(pathKey(ref), { ...store.get(pathKey(ref)), ...data });
    } else {
      store.set(pathKey(ref), { ...data });
    }
  };
  const addDoc = async (colRef, data) => {
    const id = `auto-${store.size + 1}`;
    store.set(`${colRef.col}/${id}`, { ...data });
    return { id };
  };
  const updateDoc = async (ref, data) => {
    store.set(pathKey(ref), { ...(store.get(pathKey(ref)) || {}), ...data });
  };
  const deleteDoc = async (ref) => {
    store.delete(pathKey(ref));
  };
  const runTransaction = async (_db, fn) => fn({
    get: getDoc,
    set: (ref, data) => store.set(pathKey(ref), { ...data }),
    update: (ref, data) => store.set(pathKey(ref), { ...(store.get(pathKey(ref)) || {}), ...data }),
  });
  const writeBatch = () => ({ set: vi.fn(), delete: vi.fn(), commit: vi.fn() });

  return {
    addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction,
    serverTimestamp, setDoc, updateDoc, where, writeBatch,
  };
});

import { deliverScheduledMessageDirect } from './sparkDirectApi';

describe('deliverScheduledMessageDirect', () => {
  beforeEach(() => {
    store.clear();
    store.set('users/uid-owner-1', { role: 'owner', ownerProfileId: 'O1', name: 'Adaeze Nwosu' });
    store.set('publicProfiles/uid-guest-1', { role: 'client', profileId: 'G1', name: 'Sarah Johnson' });
    store.set('publicProfiles/uid-agent-1', { role: 'agent', profileId: 'A1', name: 'Sam Adeyemi' });
  });

  it('delivers guest scheduled messages to Firestore conversations and notifications once per delivery key', async () => {
    const first = await deliverScheduledMessageDirect({
      schedule: { id: 'SCH-1', title: 'Welcome note' },
      deliveryKey: 'stay:R1:on_check_in:0',
      targetType: 'guest',
      recipientIds: ['G1'],
      listingId: 'L1',
      listingAgentId: 'A1',
      guestName: 'Sarah Johnson',
      senderRole: 'owner',
      senderId: 'O1',
      senderName: 'Adaeze Nwosu',
      renderedBody: 'Welcome to Villa Lagos, Sarah!',
    });

    expect(first.ok).toBe(true);
    expect(first.delivered[0].wrote).toBe(true);

    const conv = store.get('conversations/G1:A1');
    expect(conv.guestUid).toBe('uid-guest-1');
    expect(conv.agentUid).toBe('uid-agent-1');
    expect(conv.unreadGuest).toBe(1);
    expect(conv.messages).toHaveLength(1);
    expect(conv.messages[0]).toMatchObject({
      sender: 'agent',
      senderRole: 'owner',
      senderName: 'Adaeze Nwosu',
      text: 'Welcome to Villa Lagos, Sarah!',
      scheduledTitle: 'Welcome note',
    });

    const bell = store.get('notifications/NOTIF-stay_R1_on_check_in_0-G1');
    expect(bell).toMatchObject({
      recipientRole: 'client',
      recipientId: 'G1',
      category: 'messages',
      view: 'client-messages',
      readAt: null,
    });

    // Duplicate retry with the same deliveryKey does not append a second message.
    const second = await deliverScheduledMessageDirect({
      schedule: { id: 'SCH-1', title: 'Welcome note' },
      deliveryKey: 'stay:R1:on_check_in:0',
      targetType: 'guest',
      recipientIds: ['G1'],
      listingId: 'L1',
      listingAgentId: 'A1',
      renderedBody: 'Welcome to Villa Lagos, Sarah!',
    });
    expect(second.delivered[0].wrote).toBe(false);
    expect(store.get('conversations/G1:A1').messages).toHaveLength(1);
  });

  it('delivers scheduled notices to Firestore notices and bell notifications idempotently', async () => {
    const res = await deliverScheduledMessageDirect({
      schedule: { id: 'SCH-2', title: 'Agent check-in', ownerId: 'O1' },
      deliveryKey: 'one_time:SCH-2',
      targetType: 'agent',
      recipientIds: ['A1'],
      listingId: 'L1',
      senderRole: 'owner',
      senderId: 'O1',
      senderName: 'Adaeze Nwosu',
      renderedBody: 'Please confirm AC service before Friday.',
    });

    expect(res.ok).toBe(true);
    const noticeId = res.delivered[0].id;
    const notice = store.get(`notices/${noticeId}`);
    expect(notice).toMatchObject({
      ownerId: 'O1',
      agentId: 'A1',
      fromRole: 'owner',
      kind: 'scheduled',
      readByAgent: false,
      text: 'Please confirm AC service before Friday.',
    });

    const bell = store.get('notifications/NOTIF-one_time_SCH-2-A1');
    expect(bell).toMatchObject({
      recipientRole: 'agent',
      recipientId: 'A1',
      category: 'messages',
      view: 'agent-notices',
      readAt: null,
    });
  });
});
