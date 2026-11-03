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
      setDoc(doc(firestore, 'users/client-uid'), { role: 'client', guestProfileId: 'guest-profile' }),
      setDoc(doc(firestore, 'users/other-client'), { role: 'client', guestProfileId: 'other-guest' }),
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
    await assertFails(updateDoc(doc(clientDb, 'users/client-uid'), { role: 'agent' }));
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
