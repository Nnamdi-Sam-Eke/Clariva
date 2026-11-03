// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, connectAuthEmulator, signOut } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const projectId = 'clariva-rules-tests';
const app = initializeApp({
  apiKey: 'emulator-test-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  appId: '1:123456789:web:emulator-test',
}, `booking-test-${Date.now()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, 'us-central1');

connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8080);
connectFunctionsEmulator(functions, '127.0.0.1', 5001);

let client;
let listingId;

beforeAll(async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const agentCredential = await createUserWithEmailAndPassword(auth, `agent-${suffix}@example.test`, 'Test-pass-123');
  await setDoc(doc(db, 'users', agentCredential.user.uid), {
    role: 'agent',
    agentProfileId: agentCredential.user.uid,
  });
  listingId = `booking-test-${suffix}`;
  await setDoc(doc(db, 'listings', listingId), {
    agentId: agentCredential.user.uid,
    ownerId: '',
    name: 'Transaction test listing',
    type: 'Apartment',
    rate: 100,
    published: true,
    photos: [],
    bookingRevision: 0,
  });
  await signOut(auth);

  const clientCredential = await createUserWithEmailAndPassword(auth, `client-${suffix}@example.test`, 'Test-pass-123');
  client = clientCredential.user;
  await setDoc(doc(db, 'users', client.uid), {
    role: 'client',
    guestProfileId: client.uid,
  });
});

afterAll(async () => {
  await signOut(auth);
  await deleteApp(app);
});

describe('transactional booking function', () => {
  it('allows only one overlapping booking when requests race', async () => {
    const createReservation = httpsCallable(functions, 'createReservation');
    const payload = {
      listingId,
      guestId: client.uid,
      in: '2027-01-15',
      out: '2027-01-19',
      channel: 'Direct',
      request: '',
      guestCount: 2,
    };

    const results = await Promise.allSettled([
      createReservation(payload),
      createReservation(payload),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected.reason.code).toContain('already-exists');
  });

  it('denies clients from writing reservations directly', async () => {
    const directWrite = setDoc(doc(db, 'reservations', `direct-${Date.now()}`), {
      guestId: client.uid,
      listingId,
      in: '2027-02-01',
      out: '2027-02-04',
      status: 'pending',
    });
    await expect(directWrite).rejects.toBeTruthy();
  });
});
