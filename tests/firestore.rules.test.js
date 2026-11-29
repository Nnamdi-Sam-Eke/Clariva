// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const projectId = 'clariva-rules-tests';
const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: {
    rules: readFileSync(fileURLToPath(new URL('../firestore.rules', import.meta.url)), 'utf8'),
  },
  storage: {
    rules: readFileSync(fileURLToPath(new URL('../storage.rules', import.meta.url)), 'utf8'),
  },
});

async function seedData() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await Promise.all([
      setDoc(doc(firestore, 'users/agent-uid'), { role: 'agent', agentProfileId: 'agent-profile' }),
      setDoc(doc(firestore, 'users/owner-uid'), { role: 'owner', ownerProfileId: 'owner-profile' }),
      setDoc(doc(firestore, 'users/other-owner-uid'), { role: 'owner', ownerProfileId: 'another-owner' }),
      setDoc(doc(firestore, 'users/client-uid'), { role: 'client', guestProfileId: 'guest-profile' }),
      setDoc(doc(firestore, 'users/other-client'), { role: 'client', guestProfileId: 'other-guest' }),
      setDoc(doc(firestore, 'users/field-uid'), { role: 'field', fieldProfileId: 'field-profile', name: 'Field staff' }),
      setDoc(doc(firestore, 'users/other-field-uid'), { role: 'field', fieldProfileId: 'other-field-profile', name: 'Other staff' }),
      setDoc(doc(firestore, 'listings/owned-listing'), {
        agentId: 'agent-profile',
        ownerId: 'owner-profile',
        published: true,
        name: 'Owned stay',
      }),
      setDoc(doc(firestore, 'listings/unpublished-listing'), {
        agentId: 'agent-profile',
        ownerId: 'owner-profile',
        published: false,
        name: 'Unpublished stay',
      }),
      setDoc(doc(firestore, 'listings/other-owner-listing'), {
        agentId: 'agent-profile',
        ownerId: 'another-owner',
        published: true,
        name: 'Another owner stay',
      }),
      setDoc(doc(firestore, 'reservations/guest-reservation'), {
        guestId: 'guest-profile',
        ownerId: 'owner-profile',
        listingId: 'owned-listing',
      }),
      setDoc(doc(firestore, 'reservations/other-reservation'), {
        guestId: 'other-guest',
        ownerId: 'owner-profile',
        listingId: 'owned-listing',
      }),
    ]);
  });
}

beforeAll(async () => {
  await seedData();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedData();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('Firestore and Storage role rules', () => {
  it('scopes owner tasks to the owner and assigned field account', async () => {
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const fieldDb = testEnv.authenticatedContext('field-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner').firestore();
    const task = {
      ownerUid: 'owner-uid',
      ownerId: 'owner-profile',
      title: 'Inspect the pump',
      listingId: 'owned-listing',
      listingName: 'Owned stay',
      assigneeUid: 'field-uid',
      assigneeId: 'field-profile',
      assigneeName: 'Field staff',
      dueDate: '2030-07-12',
      status: 'open',
      done: false,
      createdAt: new Date().toISOString(),
    };

    await assertSucceeds(setDoc(doc(ownerDb, 'ownerTasks/task-1'), task));
    await assertSucceeds(getDoc(doc(ownerDb, 'ownerTasks/task-1')));
    await assertSucceeds(getDoc(doc(fieldDb, 'ownerTasks/task-1')));
    await assertFails(getDoc(doc(otherOwnerDb, 'ownerTasks/task-1')));
    await assertFails(updateDoc(doc(fieldDb, 'ownerTasks/task-1'), { title: 'Take over task' }));
    await assertSucceeds(updateDoc(doc(fieldDb, 'ownerTasks/task-1'), { done: true, status: 'done' }));

    await assertSucceeds(setDoc(doc(ownerDb, 'taskNotifications/assigned-1'), {
      taskId: 'task-1',
      recipientUid: 'field-uid',
      title: 'Task assigned to you',
      body: 'Inspect the pump · Owned stay',
      read: false,
      createdAt: new Date().toISOString(),
    }));
    await assertSucceeds(getDoc(doc(fieldDb, 'taskNotifications/assigned-1')));
    await assertFails(getDoc(doc(ownerDb, 'taskNotifications/assigned-1')));
    await assertSucceeds(updateDoc(doc(fieldDb, 'taskNotifications/assigned-1'), { read: true }));
  });

  it('scopes owner/on-site threads to the property owner and selected field account', async () => {
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const fieldDb = testEnv.authenticatedContext('field-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const otherFieldDb = testEnv.authenticatedContext('other-field-uid').firestore();
    const thread = {
      ownerUid: 'owner-uid',
      ownerId: 'owner-profile',
      ownerName: 'Owner',
      fieldUid: 'field-uid',
      fieldId: 'field-profile',
      fieldName: 'Field staff',
      listingId: 'owned-listing',
      listingName: 'Owned stay',
      messages: [{
        id: 'owner-message-1',
        senderRole: 'owner',
        senderUid: 'owner-uid',
        senderId: 'owner-profile',
        senderName: 'Owner',
        text: 'Please check the pump.',
        createdAt: new Date().toISOString(),
      }],
      unreadOwner: 0,
      unreadField: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await assertSucceeds(setDoc(doc(ownerDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid'), thread));
    await assertSucceeds(getDoc(doc(ownerDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid')));
    await assertSucceeds(getDoc(doc(fieldDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid')));
    await assertFails(getDoc(doc(otherOwnerDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid')));
    await assertFails(getDoc(doc(otherFieldDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid')));
    await assertFails(setDoc(doc(fieldDb, 'ownerOnsiteThreads/field-created'), thread));
    await assertFails(setDoc(doc(ownerDb, 'ownerOnsiteThreads/wrong-property'), {
      ...thread,
      listingId: 'other-owner-listing',
    }));

    await assertSucceeds(updateDoc(doc(fieldDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid'), {
      messages: [...thread.messages, {
        id: 'field-message-1',
        senderRole: 'field',
        senderUid: 'field-uid',
        senderId: 'field-profile',
        senderName: 'Field staff',
        text: 'I will inspect it now.',
        createdAt: new Date().toISOString(),
      }],
      unreadOwner: 1,
      unreadField: 0,
      updatedAt: new Date().toISOString(),
    }));
    await assertFails(updateDoc(doc(otherFieldDb, 'ownerOnsiteThreads/owned-listing__owner-uid__field-uid'), {
      messages: [...thread.messages, {
        id: 'intruder-message',
        senderRole: 'field',
        senderUid: 'other-field-uid',
        senderId: 'other-field-uid',
        senderName: 'Intruder',
        text: 'Unauthorized',
        createdAt: new Date().toISOString(),
      }],
      unreadOwner: 1,
      unreadField: 0,
      updatedAt: new Date().toISOString(),
    }));
  });

  it('lets agents manage only listings assigned to their profile', async () => {
    const firestore = testEnv.authenticatedContext('agent-uid').firestore();
    await assertSucceeds(getDoc(doc(firestore, 'listings/owned-listing')));
    await assertSucceeds(setDoc(doc(firestore, 'listings/new-listing'), {
      agentId: 'agent-profile',
      ownerId: '',
      published: true,
      name: 'New stay',
    }));
    await assertFails(setDoc(doc(firestore, 'listings/foreign-listing'), {
      agentId: 'another-agent',
      ownerId: '',
      published: true,
      name: 'Foreign stay',
    }));
    await assertFails(updateDoc(doc(firestore, 'listings/owned-listing'), {
      agentId: 'another-agent',
    }));
  });

  it('limits owners and clients to their own listing and reservation scope', async () => {
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();

    await assertSucceeds(getDoc(doc(ownerDb, 'listings/owned-listing')));
    await assertSucceeds(getDoc(doc(ownerDb, 'listings/unpublished-listing')));
    await assertFails(getDoc(doc(ownerDb, 'listings/other-owner-listing')));
    await assertSucceeds(getDoc(doc(clientDb, 'listings/owned-listing')));
    await assertFails(getDoc(doc(clientDb, 'listings/unpublished-listing')));
    await assertSucceeds(getDoc(doc(clientDb, 'reservations/guest-reservation')));
    await assertFails(getDoc(doc(clientDb, 'reservations/other-reservation')));
    await assertFails(setDoc(doc(clientDb, 'reservations/direct-write'), {
      guestId: 'guest-profile',
      listingId: 'owned-listing',
    }));
  });

  it('allows profile edits but blocks role or ownership escalation', async () => {
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(updateDoc(doc(clientDb, 'users/client-uid'), {
      bio: 'A traveler',
      location: 'Lagos',
      listingIds: ['owned-listing'],
    }));
    await assertSucceeds(updateDoc(doc(clientDb, 'users/client-uid'), {
      savedListingIds: ['owned-listing'],
    }));
    await assertFails(updateDoc(doc(clientDb, 'users/client-uid'), {
      savedListingIds: Array.from({ length: 501 }, (_, index) => `listing-${index}`),
    }));
    await assertFails(updateDoc(doc(clientDb, 'users/client-uid'), { role: 'agent' }));
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    await assertFails(updateDoc(doc(agentDb, 'users/agent-uid'), {
      savedListingIds: ['owned-listing'],
    }));
  });

  it('stores profile and listing images under the correct authenticated owner', async () => {
    const ownerStorage = testEnv.authenticatedContext('owner-uid').storage();
    const clientStorage = testEnv.authenticatedContext('client-uid').storage();
    const image = new Uint8Array([255, 216, 255, 217]);
    await assertSucceeds(uploadBytes(ref(ownerStorage, 'users/owner-uid/profile/avatar.jpg'), image, {
      contentType: 'image/jpeg',
    }));
    await assertFails(uploadBytes(ref(clientStorage, 'users/owner-uid/profile/avatar.jpg'), image, {
      contentType: 'image/jpeg',
    }));
    await assertSucceeds(uploadBytes(ref(ownerStorage, 'listings/owned-listing/photos/stay.jpg'), image, {
      contentType: 'image/jpeg',
    }));
    await assertSucceeds(getBytes(ref(clientStorage, 'listings/owned-listing/photos/stay.jpg')));
  });
});
