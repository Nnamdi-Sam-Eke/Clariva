import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  collection: vi.fn((...parts) => ({ parts })),
  doc: vi.fn((...parts) => ({ parts })),
  query: vi.fn((...parts) => ({ parts })),
  where: vi.fn((...parts) => ({ parts })),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => 'server-timestamp'),
}));

vi.mock('firebase/firestore', () => mocks);
vi.mock('./firebase', () => ({ db: {}, functions: {} }));

import {
  findUserByProfileId,
  saveGuestBookmarks,
  markConversationRead,
  sendOwnerOnsiteMessage,
  sendConversationMessage,
  watchConversations,
  watchOwnerOnsiteThreads,
  watchOwnerTasks,
} from './firestoreApi';

describe('Firestore conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.serverTimestamp.mockReturnValue('server-timestamp');
  });

  it('resolves a participant profile ID to its Firebase account UID', async () => {
    mocks.getDocs.mockResolvedValue({
      docs: [{
        id: 'agent-uid',
        data: () => ({ role: 'agent', agentProfileId: 'A1' }),
      }],
    });

    await expect(findUserByProfileId('agent', 'A1')).resolves.toEqual({
      uid: 'agent-uid',
      role: 'agent',
      agentProfileId: 'A1',
    });
  });

  it('stores deduplicated bookmarks on the signed-in guest profile', async () => {
    await saveGuestBookmarks('guest-uid', ['listing-1', 'listing-1', 'listing-2']);

    expect(mocks.updateDoc).toHaveBeenCalledWith(
      { parts: [{}, 'users', 'guest-uid'] },
      { savedListingIds: ['listing-1', 'listing-2'], updatedAt: 'server-timestamp' },
    );
  });

  it('creates a participant-linked conversation with the first message', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({ exists: () => false }),
      set: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation((_db, callback) => callback(transaction));

    await sendConversationMessage({
      conversationId: 'G1__A1',
      senderRole: 'guest',
      senderUid: 'guest-uid',
      senderProfileId: 'G1',
      recipientUid: 'agent-uid',
      recipientProfileId: 'A1',
      text: 'Hello agent',
    });

    expect(transaction.set).toHaveBeenCalledWith(
      { parts: [{}, 'conversations', 'G1__A1'] },
      expect.objectContaining({
        guestUid: 'guest-uid',
        guestId: 'G1',
        agentUid: 'agent-uid',
        agentId: 'A1',
        unreadAgent: 1,
        unreadGuest: 0,
        messages: [expect.objectContaining({ sender: 'guest', text: 'Hello agent' })],
      }),
    );
  });

  it('appends replies transactionally and updates unread counts', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({
        exists: () => true,
        data: () => ({
          guestUid: 'guest-uid',
          guestId: 'G1',
          agentUid: 'agent-uid',
          agentId: 'A1',
          messages: [{ id: 'existing', sender: 'guest', text: 'Hi' }],
          unreadAgent: 3,
          unreadGuest: 2,
        }),
      }),
      set: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation((_db, callback) => callback(transaction));

    await sendConversationMessage({
      conversationId: 'G1__A1',
      senderRole: 'agent',
      senderUid: 'agent-uid',
      senderProfileId: 'A1',
      recipientUid: 'guest-uid',
      recipientProfileId: 'G1',
      text: 'Reply',
    });

    expect(transaction.update).toHaveBeenCalledWith(
      { parts: [{}, 'conversations', 'G1__A1'] },
      expect.objectContaining({
        unreadAgent: 0,
        unreadGuest: 3,
        messages: [
          { id: 'existing', sender: 'guest', text: 'Hi' },
          expect.objectContaining({ sender: 'agent', text: 'Reply' }),
        ],
      }),
    );
  });

  it('subscribes by UID and profile ID and normalizes conversation snapshots', () => {
    const listeners = [];
    const unsubscribe = vi.fn();
    mocks.onSnapshot.mockImplementation((_query, listener) => {
      listeners.push(listener);
      return unsubscribe;
    });

    const onChange = vi.fn();
    const stop = watchConversations({
      role: 'agent',
      uid: 'agent-uid',
      profileId: 'A1',
      onChange,
      onError: vi.fn(),
    });

    expect(listeners).toHaveLength(2);
    listeners[0]({
      docChanges: () => [{
        type: 'added',
        doc: {
          id: 'conversation-id',
          data: () => ({
            guestId: 'G1',
            guestUid: 'guest-uid',
            agentId: 'A1',
            agentUid: 'agent-uid',
            unreadAgent: 2,
            messages: [{ id: 'm1', sender: 'guest', text: 'Hello', createdAt: '2026-01-01' }],
            updatedAt: { toDate: () => new Date('2026-01-01T00:00:00.000Z') },
          }),
        },
      }],
    });

    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({
        id: 'conversation-id',
        guest: 'G1',
        agentId: 'A1',
        unreadAgent: 2,
        messages: [expect.objectContaining({ sender: 'guest', text: 'Hello' })],
      }),
    ]);

    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('subscribes to tasks scoped to both owner account and owner profile', () => {
    let onSnapshotCallback;
    mocks.onSnapshot.mockImplementation((_query, callback) => {
      onSnapshotCallback = callback;
      return vi.fn();
    });
    const onChange = vi.fn();

    watchOwnerTasks({
      role: 'owner',
      uid: 'owner-uid',
      profileId: 'owner-profile',
      onChange,
      onError: vi.fn(),
    });

    expect(mocks.where).toHaveBeenCalledWith('ownerUid', '==', 'owner-uid');
    expect(mocks.where).toHaveBeenCalledWith('ownerId', '==', 'owner-profile');
    onSnapshotCallback({
      docs: [{
        id: 'task-1',
        data: () => ({ title: 'Inspect pump', done: false, createdAt: '2026-11-07T08:00:00.000Z' }),
      }],
    });
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'task-1', title: 'Inspect pump', status: 'open', done: false }),
    ]);
  });

  it('subscribes to property chat threads scoped to the signed-in role', () => {
    let onSnapshotCallback;
    mocks.onSnapshot.mockImplementation((_query, callback) => {
      onSnapshotCallback = callback;
      return vi.fn();
    });
    const onChange = vi.fn();

    watchOwnerOnsiteThreads({
      role: 'field',
      uid: 'field-uid',
      profileId: 'field-profile',
      onChange,
      onError: vi.fn(),
    });

    expect(mocks.where).toHaveBeenCalledWith('fieldUid', '==', 'field-uid');
    expect(mocks.where).toHaveBeenCalledWith('fieldId', '==', 'field-profile');
    onSnapshotCallback({
      docs: [{
        id: 'listing__owner-uid__field-uid',
        data: () => ({
          ownerUid: 'owner-uid',
          ownerId: 'owner-profile',
          fieldUid: 'field-uid',
          fieldId: 'field-profile',
          listingId: 'listing',
          updatedAt: { toDate: () => new Date('2026-01-01T00:00:00.000Z') },
          messages: [{ id: 'm1', senderRole: 'owner', text: 'Please check the pump.', createdAt: '2026-01-01' }],
        }),
      }],
    });
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 'listing__owner-uid__field-uid',
        listingId: 'listing',
        messages: [expect.objectContaining({ senderRole: 'owner', text: 'Please check the pump.' })],
      }),
    ]);
  });

  it('creates owner-started property conversations and appends field replies', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({ exists: () => false }),
      set: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation((_db, callback) => callback(transaction));

    await sendOwnerOnsiteMessage({
      threadId: 'listing__owner-uid__field-uid',
      senderRole: 'owner',
      senderUid: 'owner-uid',
      senderId: 'owner-profile',
      senderName: 'Owner',
      ownerUid: 'owner-uid',
      ownerId: 'owner-profile',
      ownerName: 'Owner',
      fieldUid: 'field-uid',
      fieldId: 'field-profile',
      fieldName: 'Field staff',
      listingId: 'listing',
      listingName: 'Owned home',
      text: 'Please check the pump.',
    });
    expect(transaction.set).toHaveBeenCalledWith(
      { parts: [{}, 'ownerOnsiteThreads', 'listing__owner-uid__field-uid'] },
      expect.objectContaining({
        ownerUid: 'owner-uid',
        fieldUid: 'field-uid',
        listingId: 'listing',
        unreadOwner: 0,
        unreadField: 1,
        messages: [expect.objectContaining({
          senderRole: 'owner',
          senderUid: 'owner-uid',
          text: 'Please check the pump.',
        })],
      }),
    );

    transaction.get.mockResolvedValue({
      exists: () => true,
      data: () => ({
        ownerUid: 'owner-uid',
        ownerId: 'owner-profile',
        fieldUid: 'field-uid',
        fieldId: 'field-profile',
        listingId: 'listing',
        messages: [{ id: 'm1', senderRole: 'owner', text: 'Please check the pump.' }],
        unreadOwner: 0,
        unreadField: 1,
      }),
    });
    await sendOwnerOnsiteMessage({
      threadId: 'listing__owner-uid__field-uid',
      senderRole: 'field',
      senderUid: 'field-uid',
      senderId: 'field-profile',
      senderName: 'Field staff',
      ownerUid: 'owner-uid',
      ownerId: 'owner-profile',
      ownerName: 'Owner',
      fieldUid: 'field-uid',
      fieldId: 'field-profile',
      fieldName: 'Field staff',
      listingId: 'listing',
      listingName: 'Owned home',
      text: 'I will inspect it now.',
    });
    expect(transaction.update).toHaveBeenCalledWith(
      { parts: [{}, 'ownerOnsiteThreads', 'listing__owner-uid__field-uid'] },
      expect.objectContaining({
        unreadOwner: 1,
        unreadField: 0,
        messages: [
          { id: 'm1', senderRole: 'owner', text: 'Please check the pump.' },
          expect.objectContaining({ senderRole: 'field', text: 'I will inspect it now.' }),
        ],
      }),
    );
  });

  it('marks the correct participant unread count as read', async () => {
    const transaction = {
      get: vi.fn().mockResolvedValue({ exists: () => true }),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation((_db, callback) => callback(transaction));

    await markConversationRead('G1__A1', 'guest');

    expect(transaction.update).toHaveBeenCalledWith(
      { parts: [{}, 'conversations', 'G1__A1'] },
      { unreadGuest: 0, updatedAt: 'server-timestamp' },
    );
  });
});
