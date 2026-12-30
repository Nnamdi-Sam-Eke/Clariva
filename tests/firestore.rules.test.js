// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where,
} from 'firebase/firestore';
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

describe('Owner and agent links and date holds', () => {
  const ownerAsksAgent = {
    ownerId: 'owner-profile', agentId: 'agent-profile', listingIds: ['owned-listing'], status: 'pending', message: '', requestedAt: '2030-01-01T00:00:00.000Z', respondedAt: null,
  };
  const hold = (overrides = {}) => ({
    listingId: 'owned-listing', ownerId: 'owner-profile', agentId: 'agent-profile', in: '2030-02-01', out: '2030-02-03', note: '', status: 'pending', createdAt: '2030-01-01T00:00:00.000Z', respondedAt: null, responseNote: '', reservationId: null, ...overrides,
  });
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

  it('lets only the owner and the agent in a link read it, and nobody write it', async () => {
    await seedDoc('agentLinks/link-1', ownerAsksAgent);
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'agentLinks/link-1')));
    await assertSucceeds(getDoc(doc(agentDb, 'agentLinks/link-1')));
    await assertFails(getDoc(doc(otherOwnerDb, 'agentLinks/link-1')));
    await assertFails(getDoc(doc(clientDb, 'agentLinks/link-1')));
    await assertSucceeds(getDocs(query(collection(ownerDb, 'agentLinks'), where('ownerId', '==', 'owner-profile'))));
    await assertFails(getDocs(query(collection(ownerDb, 'agentLinks'), where('ownerId', '==', 'another-owner'))));
    await assertFails(getDocs(collection(agentDb, 'agentLinks')));
    await assertFails(setDoc(doc(ownerDb, 'agentLinks/link-2'), ownerAsksAgent));
    await assertFails(updateDoc(doc(agentDb, 'agentLinks/link-1'), { status: 'active' }));
    await assertFails(deleteDoc(doc(ownerDb, 'agentLinks/link-1')));
  });

  it('lets an agent request a hold only on a listing they manage, in their own name', async () => {
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    await assertSucceeds(setDoc(doc(agentDb, 'holdRequests/hold-1'), hold()));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-2'), hold({ agentId: 'another-agent' })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-3'), hold({ ownerId: 'another-owner' })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-4'), hold({ status: 'approved' })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-5'), hold({ in: '2030-02-03', out: '2030-02-01' })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-6'), hold({ in: 'tomorrow' })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-7'), hold({ note: 'x'.repeat(501) })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-8'), hold({ extra: true })));
    await assertFails(setDoc(doc(agentDb, 'holdRequests/hold-9'), hold({ reservationId: 'RES-1' })));
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    await assertFails(setDoc(doc(ownerDb, 'holdRequests/hold-10'), hold()));
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertFails(setDoc(doc(clientDb, 'holdRequests/hold-11'), hold()));
  });

  it('lets the owner answer a waiting hold, changing only the answer fields', async () => {
    await seedDoc('holdRequests/hold-1', hold());
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    await assertFails(updateDoc(doc(ownerDb, 'holdRequests/hold-1'), { status: 'approved' }));
    await assertFails(updateDoc(doc(ownerDb, 'holdRequests/hold-1'), { status: 'approved', respondedAt: '2030-01-02T00:00:00.000Z', out: '2030-03-01' }));
    await assertFails(updateDoc(doc(ownerDb, 'holdRequests/hold-1'), { status: 'cancelled', respondedAt: '2030-01-02T00:00:00.000Z' }));
    await assertFails(updateDoc(doc(otherOwnerDb, 'holdRequests/hold-1'), { status: 'approved', respondedAt: '2030-01-02T00:00:00.000Z' }));
    await assertFails(updateDoc(doc(agentDb, 'holdRequests/hold-1'), { status: 'approved', respondedAt: '2030-01-02T00:00:00.000Z' }));
    await assertSucceeds(updateDoc(doc(ownerDb, 'holdRequests/hold-1'), {
      status: 'approved', respondedAt: '2030-01-02T00:00:00.000Z', responseNote: 'Fine', reservationId: 'RES-1',
    }));
    // Once answered it cannot be answered again.
    await assertFails(updateDoc(doc(ownerDb, 'holdRequests/hold-1'), { status: 'declined', respondedAt: '2030-01-03T00:00:00.000Z' }));
  });

  it('lets the agent cancel their own waiting hold, and nothing else about it', async () => {
    await seedDoc('holdRequests/hold-1', hold());
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    await assertFails(updateDoc(doc(agentDb, 'holdRequests/hold-1'), { status: 'cancelled' }));
    await assertFails(updateDoc(doc(agentDb, 'holdRequests/hold-1'), { status: 'cancelled', respondedAt: '2030-01-02T00:00:00.000Z', in: '2030-05-01' }));
    await assertSucceeds(updateDoc(doc(agentDb, 'holdRequests/hold-1'), { status: 'cancelled', respondedAt: '2030-01-02T00:00:00.000Z' }));
    await assertFails(deleteDoc(doc(agentDb, 'holdRequests/hold-1')));
  });

  it('shows holds only to the owner and agent they concern', async () => {
    await seedDoc('holdRequests/hold-1', hold());
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDocs(query(collection(ownerDb, 'holdRequests'), where('ownerId', '==', 'owner-profile'))));
    await assertSucceeds(getDocs(query(collection(agentDb, 'holdRequests'), where('agentId', '==', 'agent-profile'))));
    await assertFails(getDoc(doc(otherOwnerDb, 'holdRequests/hold-1')));
    await assertFails(getDoc(doc(clientDb, 'holdRequests/hold-1')));
    await assertFails(getDocs(collection(ownerDb, 'holdRequests')));
  });
});

describe('Field-worker invites and team links', () => {
  const invite = (overrides = {}) => ({
    token: 'abcdefghijklmnopqrstuvwx', kind: 'field', inviterRole: 'owner', inviterId: 'owner-profile', inviterUid: 'owner-uid', label: 'Cleaner', roleTitle: 'Cleaner', status: 'pending', createdAt: '2030-01-01T00:00:00.000Z', expiresAt: '2030-01-15T00:00:00.000Z', ...overrides,
  });
  const teamLink = (overrides = {}) => ({
    principalRole: 'owner', principalId: 'owner-profile', principalUid: 'owner-uid', staffId: 'field-profile', staffUid: 'field-uid', staffName: 'Bola', inviteId: 'inv-1', createdAt: '2030-01-01T00:00:00.000Z', ...overrides,
  });
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

  it('shows an invite only to the person who sent it, and lets nobody write it', async () => {
    await seedDoc('invites/inv-1', invite());
    await seedDoc('invites/inv-2', invite({ inviterRole: 'agent', inviterId: 'agent-profile', inviterUid: 'agent-uid' }));
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const fieldDb = testEnv.authenticatedContext('field-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'invites/inv-1')));
    await assertSucceeds(getDoc(doc(agentDb, 'invites/inv-2')));
    await assertFails(getDoc(doc(agentDb, 'invites/inv-1')));
    await assertFails(getDoc(doc(ownerDb, 'invites/inv-2')));
    await assertFails(getDoc(doc(otherOwnerDb, 'invites/inv-1')));
    await assertFails(getDoc(doc(fieldDb, 'invites/inv-1')));
    await assertFails(getDoc(doc(clientDb, 'invites/inv-1')));
    await assertSucceeds(getDocs(query(collection(ownerDb, 'invites'), where('inviterRole', '==', 'owner'), where('inviterId', '==', 'owner-profile'))));
    await assertFails(getDocs(collection(ownerDb, 'invites')));
    await assertFails(setDoc(doc(ownerDb, 'invites/inv-3'), invite()));
    await assertFails(updateDoc(doc(ownerDb, 'invites/inv-1'), { status: 'revoked' }));
    await assertFails(deleteDoc(doc(ownerDb, 'invites/inv-1')));
  });

  it('shows a team link to the owner or agent whose team it is and to the worker on it, and to nobody else', async () => {
    await seedDoc('fieldLinks/link-1', teamLink());
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const fieldDb = testEnv.authenticatedContext('field-uid').firestore();
    const otherFieldDb = testEnv.authenticatedContext('other-field-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'fieldLinks/link-1')));
    await assertSucceeds(getDoc(doc(fieldDb, 'fieldLinks/link-1')));
    await assertFails(getDoc(doc(otherOwnerDb, 'fieldLinks/link-1')));
    await assertFails(getDoc(doc(agentDb, 'fieldLinks/link-1')));
    await assertFails(getDoc(doc(otherFieldDb, 'fieldLinks/link-1')));
    await assertFails(getDoc(doc(clientDb, 'fieldLinks/link-1')));
    await assertSucceeds(getDocs(query(collection(ownerDb, 'fieldLinks'), where('principalRole', '==', 'owner'), where('principalId', '==', 'owner-profile'))));
    await assertSucceeds(getDocs(query(collection(fieldDb, 'fieldLinks'), where('staffId', '==', 'field-profile'))));
    await assertFails(getDocs(collection(fieldDb, 'fieldLinks')));
    await assertFails(setDoc(doc(ownerDb, 'fieldLinks/link-2'), teamLink()));
    await assertFails(setDoc(doc(fieldDb, 'fieldLinks/link-3'), teamLink()));
    await assertFails(updateDoc(doc(fieldDb, 'fieldLinks/link-1'), { staffName: 'Someone' }));
    await assertFails(deleteDoc(doc(ownerDb, 'fieldLinks/link-1')));
    await assertFails(deleteDoc(doc(fieldDb, 'fieldLinks/link-1')));
  });
});

describe('Day rules and maintenance blocks', () => {
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

  it('cannot be read or written by any signed-in person, because the functions handle them', async () => {
    await seedDoc('dayRules/rule-1', { listing: 'owned-listing', kind: 'block', in: '2030-03-10', out: '2030-03-12', note: 'private' });
    await seedDoc('maintenanceBlocks/block-1', { listing: 'owned-listing', in: '2030-05-01', out: '2030-05-03', reason: 'Plumber' });
    const people = ['owner-uid', 'agent-uid', 'other-owner-uid', 'client-uid', 'field-uid'];
    for (const uid of people) {
      const db = testEnv.authenticatedContext(uid).firestore();
      // eslint-disable-next-line no-await-in-loop
      await assertFails(getDoc(doc(db, 'dayRules/rule-1')));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(getDocs(query(collection(db, 'dayRules'), where('listing', '==', 'owned-listing'))));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(setDoc(doc(db, 'dayRules/rule-2'), { listing: 'owned-listing', kind: 'block', in: '2030-03-10', out: '2030-03-12' }));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(deleteDoc(doc(db, 'dayRules/rule-1')));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(getDoc(doc(db, 'maintenanceBlocks/block-1')));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(setDoc(doc(db, 'maintenanceBlocks/block-2'), { listing: 'owned-listing', in: '2030-05-01', out: '2030-05-03' }));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(deleteDoc(doc(db, 'maintenanceBlocks/block-1')));
    }
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'dayRules/rule-1')));
  });
});

describe('Partner offers', () => {
  const offerDoc = (overrides = {}) => ({
    listingId: 'owned-listing', ownerId: 'owner-profile', agentId: 'agent-profile', status: 'pending', maxMarkup: 20, markupPercent: null, createdAt: '2030-01-01T00:00:00.000Z', ...overrides,
  });
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

  it('shows a waiting offer only to its owner and agent, and a live one to anyone signed in', async () => {
    await seedDoc('partnerOffers/offer-1', offerDoc());
    await seedDoc('partnerOffers/offer-2', offerDoc({ status: 'active', markupPercent: 10 }));
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'partnerOffers/offer-1')));
    await assertSucceeds(getDoc(doc(agentDb, 'partnerOffers/offer-1')));
    await assertFails(getDoc(doc(otherOwnerDb, 'partnerOffers/offer-1')));
    await assertFails(getDoc(doc(clientDb, 'partnerOffers/offer-1')));
    await assertSucceeds(getDoc(doc(clientDb, 'partnerOffers/offer-2')));
    await assertSucceeds(getDoc(doc(otherOwnerDb, 'partnerOffers/offer-2')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'partnerOffers/offer-2')));
  });

  it('answers the scoped queries the app makes, and refuses an unscoped one', async () => {
    await seedDoc('partnerOffers/offer-1', offerDoc());
    await seedDoc('partnerOffers/offer-2', offerDoc({ status: 'active', markupPercent: 10 }));
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDocs(query(collection(ownerDb, 'partnerOffers'), where('ownerId', '==', 'owner-profile'))));
    await assertSucceeds(getDocs(query(collection(agentDb, 'partnerOffers'), where('agentId', '==', 'agent-profile'))));
    await assertSucceeds(getDocs(query(collection(clientDb, 'partnerOffers'), where('status', '==', 'active'))));
    await assertFails(getDocs(collection(clientDb, 'partnerOffers')));
    await assertFails(getDocs(query(collection(clientDb, 'partnerOffers'), where('ownerId', '==', 'owner-profile'))));
    await assertFails(getDocs(collection(ownerDb, 'partnerOffers')));
  });

  it('cannot be written by anyone, because the functions handle every change', async () => {
    await seedDoc('partnerOffers/offer-1', offerDoc());
    for (const uid of ['owner-uid', 'agent-uid', 'other-owner-uid', 'client-uid', 'field-uid']) {
      const db = testEnv.authenticatedContext(uid).firestore();
      // eslint-disable-next-line no-await-in-loop
      await assertFails(setDoc(doc(db, 'partnerOffers/offer-9'), offerDoc()));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(updateDoc(doc(db, 'partnerOffers/offer-1'), { status: 'active', markupPercent: 99 }));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(deleteDoc(doc(db, 'partnerOffers/offer-1')));
    }
  });
});

describe('Narrowed reads: who can see which listings, stays and accounts', () => {
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  const as = (uid) => testEnv.authenticatedContext(uid).firestore();

  beforeEach(async () => {
    await seedDoc('users/agent-uid', { role: 'agent', agentProfileId: 'agent-profile', email: 'agent@private.test', name: 'Tolu Agent' });
    await seedDoc('users/owner-uid', { role: 'owner', ownerProfileId: 'owner-profile', email: 'owner@private.test', name: 'Ada Owner' });
    await seedDoc('users/client-uid', { role: 'client', guestProfileId: 'guest-profile', email: 'guest@private.test', name: 'Chidi Guest' });
    await seedDoc('listings/partner-listing', { agentId: 'someone-else', ownerId: 'another-owner', published: true, partnerOpen: true, name: 'Open to partners' });
    await seedDoc('listings/closed-listing', { agentId: 'someone-else', ownerId: 'another-owner', published: true, name: 'Closed' });
    await seedDoc('listings/hidden-partner-listing', { agentId: 'someone-else', ownerId: 'another-owner', published: false, partnerOpen: true, name: 'Not yet live' });
    await seedDoc('reservations/agent-stay', { agentId: 'agent-profile', ownerId: 'owner-profile', guestId: 'guest-profile', listingId: 'owned-listing' });
    await seedDoc('reservations/partner-stay', { agentId: 'someone-else', partnerAgentId: 'agent-profile', ownerId: 'another-owner', guestId: 'other-guest', listingId: 'partner-listing' });
    await seedDoc('reservations/foreign-stay', { agentId: 'someone-else', ownerId: 'another-owner', guestId: 'other-guest', listingId: 'closed-listing' });
  });

  it('lets an agent read the properties they manage and those open to partners, and no others', async () => {
    const agentDb = as('agent-uid');
    await assertSucceeds(getDoc(doc(agentDb, 'listings/owned-listing')));
    await assertSucceeds(getDoc(doc(agentDb, 'listings/partner-listing')));
    await assertFails(getDoc(doc(agentDb, 'listings/closed-listing')));
    await assertFails(getDoc(doc(agentDb, 'listings/hidden-partner-listing')));
    await assertSucceeds(getDocs(query(collection(agentDb, 'listings'), where('agentId', '==', 'agent-profile'))));
    await assertSucceeds(getDocs(query(collection(agentDb, 'listings'), where('partnerOpen', '==', true), where('published', '==', true))));
    await assertFails(getDocs(collection(agentDb, 'listings')));
    await assertFails(getDocs(query(collection(agentDb, 'listings'), where('published', '==', true))));
    await assertFails(getDocs(query(collection(agentDb, 'listings'), where('partnerOpen', '==', true))));
  });

  it('gives a field worker no direct access to listings at all', async () => {
    const fieldDb = as('field-uid');
    await assertFails(getDoc(doc(fieldDb, 'listings/owned-listing')));
    await assertFails(getDocs(collection(fieldDb, 'listings')));
    await assertFails(getDocs(query(collection(fieldDb, 'listings'), where('ownerId', '==', 'owner-profile'))));
  });

  it('lets an agent read stays on their properties and through their partner offers, and no others', async () => {
    const agentDb = as('agent-uid');
    await assertSucceeds(getDoc(doc(agentDb, 'reservations/agent-stay')));
    await assertSucceeds(getDoc(doc(agentDb, 'reservations/partner-stay')));
    await assertFails(getDoc(doc(agentDb, 'reservations/foreign-stay')));
    await assertSucceeds(getDocs(query(collection(agentDb, 'reservations'), where('agentId', '==', 'agent-profile'))));
    await assertSucceeds(getDocs(query(collection(agentDb, 'reservations'), where('partnerAgentId', '==', 'agent-profile'))));
    await assertFails(getDocs(collection(agentDb, 'reservations')));
    await assertFails(getDocs(query(collection(agentDb, 'reservations'), where('agentId', '==', 'someone-else'))));
  });

  it('gives a field worker no direct access to stays, and an owner only their own', async () => {
    const fieldDb = as('field-uid');
    await assertFails(getDoc(doc(fieldDb, 'reservations/agent-stay')));
    await assertFails(getDocs(collection(fieldDb, 'reservations')));
    const ownerDb = as('owner-uid');
    await assertSucceeds(getDocs(query(collection(ownerDb, 'reservations'), where('ownerId', '==', 'owner-profile'))));
    await assertFails(getDoc(doc(ownerDb, 'reservations/foreign-stay')));
  });

  it('lets people read only their own account, since accounts hold emails', async () => {
    await assertSucceeds(getDoc(doc(as('agent-uid'), 'users/agent-uid')));
    await assertSucceeds(getDoc(doc(as('owner-uid'), 'users/owner-uid')));
    await assertSucceeds(getDoc(doc(as('client-uid'), 'users/client-uid')));
    // Nobody reads anybody else's, whatever their role.
    await assertFails(getDoc(doc(as('agent-uid'), 'users/owner-uid')));
    await assertFails(getDoc(doc(as('agent-uid'), 'users/client-uid')));
    await assertFails(getDoc(doc(as('owner-uid'), 'users/agent-uid')));
    await assertFails(getDoc(doc(as('client-uid'), 'users/agent-uid')));
    await assertFails(getDoc(doc(as('field-uid'), 'users/owner-uid')));
    await assertFails(getDocs(query(collection(as('owner-uid'), 'users'), where('role', '==', 'agent'))));
    await assertFails(getDocs(collection(as('agent-uid'), 'users')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'users/agent-uid')));
  });

  it('closes the collections the app does not use', async () => {
    await seedDoc('notices/notice-1', { ownerId: 'owner-uid', text: 'hello' });
    await seedDoc('fieldTasks/task-1', { title: 'Clean' });
    for (const uid of ['owner-uid', 'agent-uid', 'field-uid', 'client-uid']) {
      const db = as(uid);
      // eslint-disable-next-line no-await-in-loop
      await assertFails(getDoc(doc(db, 'notices/notice-1')));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(setDoc(doc(db, 'notices/notice-2'), { ownerId: uid, text: 'x' }));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(getDoc(doc(db, 'fieldTasks/task-1')));
      // eslint-disable-next-line no-await-in-loop
      await assertFails(setDoc(doc(db, 'fieldTasks/task-2'), { title: 'x' }));
    }
  });
});

describe('Public profiles', () => {
  const as = (uid) => testEnv.authenticatedContext(uid).firestore();
  const profile = (overrides = {}) => ({
    role: 'agent', profileId: 'agent-profile', name: 'Tolu Agent', location: 'Lekki', bio: 'Hello', photoURL: '', updatedAt: new Date(), ...overrides,
  });

  it('lets a person write their own profile with their own role and profile id, and nobody else’s', async () => {
    await assertSucceeds(setDoc(doc(as('agent-uid'), 'publicProfiles/agent-uid'), profile()));
    await assertSucceeds(setDoc(doc(as('owner-uid'), 'publicProfiles/owner-uid'), profile({ role: 'owner', profileId: 'owner-profile', name: 'Ada Owner' })));
    await assertSucceeds(setDoc(doc(as('client-uid'), 'publicProfiles/client-uid'), profile({ role: 'client', profileId: 'guest-profile', name: 'Chidi' })));
    await assertSucceeds(setDoc(doc(as('field-uid'), 'publicProfiles/field-uid'), profile({ role: 'field', profileId: 'field-profile', name: 'Bola' })));
    await assertSucceeds(updateDoc(doc(as('agent-uid'), 'publicProfiles/agent-uid'), { bio: 'Now with more words' }));
    await assertFails(setDoc(doc(as('agent-uid'), 'publicProfiles/owner-uid'), profile()));
    await assertFails(deleteDoc(doc(as('agent-uid'), 'publicProfiles/agent-uid')));
  });

  it('refuses a profile that claims another role or id, adds fields, or is badly formed', async () => {
    const db = as('agent-uid');
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ role: 'owner' })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ profileId: 'owner-profile' })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ email: 'agent@private.test' })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ isAdmin: true })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ name: '' })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ name: 'x'.repeat(121) })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ bio: 'x'.repeat(1001) })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ location: 'x'.repeat(121) })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ photoURL: 'x'.repeat(601) })));
    await assertFails(setDoc(doc(db, 'publicProfiles/agent-uid'), profile({ name: 42 })));
  });

  it('lets anyone signed in read profiles, by role or by profile id, and nobody who is signed out', async () => {
    await testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), 'publicProfiles/agent-uid'), profile()));
    for (const uid of ['owner-uid', 'client-uid', 'field-uid', 'agent-uid']) {
      // eslint-disable-next-line no-await-in-loop
      await assertSucceeds(getDoc(doc(as(uid), 'publicProfiles/agent-uid')));
      // eslint-disable-next-line no-await-in-loop
      await assertSucceeds(getDocs(query(collection(as(uid), 'publicProfiles'), where('role', '==', 'agent'))));
      // eslint-disable-next-line no-await-in-loop
      await assertSucceeds(getDocs(query(collection(as(uid), 'publicProfiles'), where('profileId', '==', 'agent-profile'))));
    }
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'publicProfiles/agent-uid')));
  });
});

describe('Sub-agents', () => {
  const seedDoc = (path, data) => testEnv.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

  it('belong to the owner who made them, and nobody else can read or change them', async () => {
    await seedDoc('subagents/sub-1', { name: 'My helper', linkedOwnerId: 'owner-profile' });
    const ownerDb = testEnv.authenticatedContext('owner-uid').firestore();
    const otherOwnerDb = testEnv.authenticatedContext('other-owner-uid').firestore();
    const agentDb = testEnv.authenticatedContext('agent-uid').firestore();
    const clientDb = testEnv.authenticatedContext('client-uid').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'subagents/sub-1')));
    await assertSucceeds(getDocs(query(collection(ownerDb, 'subagents'), where('linkedOwnerId', '==', 'owner-profile'))));
    await assertSucceeds(setDoc(doc(ownerDb, 'subagents/sub-2'), { name: 'Another', linkedOwnerId: 'owner-profile' }));
    await assertSucceeds(updateDoc(doc(ownerDb, 'subagents/sub-1'), { name: 'Renamed' }));
    await assertFails(setDoc(doc(ownerDb, 'subagents/sub-3'), { name: 'For someone else', linkedOwnerId: 'another-owner' }));
    await assertFails(updateDoc(doc(ownerDb, 'subagents/sub-1'), { linkedOwnerId: 'another-owner' }));
    await assertFails(getDoc(doc(otherOwnerDb, 'subagents/sub-1')));
    await assertFails(updateDoc(doc(otherOwnerDb, 'subagents/sub-1'), { name: 'Hijacked' }));
    await assertFails(deleteDoc(doc(otherOwnerDb, 'subagents/sub-1')));
    await assertFails(getDoc(doc(agentDb, 'subagents/sub-1')));
    await assertFails(updateDoc(doc(agentDb, 'subagents/sub-1'), { name: 'Hijacked' }));
    await assertFails(getDoc(doc(clientDb, 'subagents/sub-1')));
    await assertFails(getDocs(collection(ownerDb, 'subagents')));
    await assertSucceeds(deleteDoc(doc(ownerDb, 'subagents/sub-1')));
  });
});
