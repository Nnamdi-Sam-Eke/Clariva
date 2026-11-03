import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  query,
  where,
  serverTimestamp,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions, storage } from './firebase';
import { COLLECTIONS } from './collections';

// ——— Users / profiles ———
export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, COLLECTIONS.users, uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export function watchUserProfile(uid, onChange, onError) {
  return onSnapshot(doc(db, COLLECTIONS.users, uid), (snapshot) => {
    onChange(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
  }, onError);
}

export async function upsertUserProfile(uid, data) {
  await setDoc(
    doc(db, COLLECTIONS.users, uid),
    { ...data, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

export async function findUserByProfileId(role, profileId) {
  if (!profileId) return null;
  if (!['agent', 'subagent', 'client'].includes(role)) {
    throw new Error('Only client and agent profiles can participate in conversations.');
  }
  const isAgent = role === 'agent' || role === 'subagent';
  const profileField = isAgent ? 'agentProfileId' : 'guestProfileId';
  const q = query(
    collection(db, COLLECTIONS.users),
    where(profileField, '==', profileId),
  );
  const snap = await getDocs(q);
  const match = snap.docs.find((userDoc) => {
    const data = userDoc.data();
    return isAgent
      ? data.role === 'agent' || data.role === 'subagent'
      : data.role === 'client';
  });
  if (match) return { uid: match.id, ...match.data() };

  const accountSnapshot = await getDoc(doc(db, COLLECTIONS.users, profileId));
  if (!accountSnapshot.exists()) return null;
  const account = accountSnapshot.data();
  const roleMatches = isAgent
    ? account.role === 'agent' || account.role === 'subagent'
    : account.role === 'client';
  return roleMatches && (account[profileField] || accountSnapshot.id) === profileId
    ? { uid: accountSnapshot.id, ...account }
    : null;
}

// ——— Listings ———
export async function fetchListingsForAgent(agentId) {
  const q = query(collection(db, COLLECTIONS.listings), where('agentId', '==', agentId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function fetchListingsForOwner(ownerId) {
  const q = query(collection(db, COLLECTIONS.listings), where('ownerId', '==', ownerId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function fetchAllListings() {
  const snap = await getDocs(collection(db, COLLECTIONS.listings));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function saveListing(listing) {
  if (listing.id) {
    const { id, ...rest } = listing;
    await setDoc(doc(db, COLLECTIONS.listings, id), { ...rest, updatedAt: serverTimestamp() }, { merge: true });
    return id;
  }
  const ref = await addDoc(collection(db, COLLECTIONS.listings), {
    ...listing,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteListing(listingId) {
  await deleteDoc(doc(db, COLLECTIONS.listings, listingId));
}

export function watchWorkspaceListings({ role, profileId, onChange, onError }) {
  let listingsQuery;
  if (role === 'owner') {
    listingsQuery = query(collection(db, COLLECTIONS.listings), where('ownerId', '==', profileId));
  } else if (role === 'client') {
    listingsQuery = query(collection(db, COLLECTIONS.listings), where('published', '==', true));
  } else {
    listingsQuery = collection(db, COLLECTIONS.listings);
  }

  return onSnapshot(listingsQuery, (snapshot) => {
    onChange(snapshot.docs.map((listingDoc) => ({
      id: listingDoc.id,
      ...listingDoc.data(),
    })));
  }, onError);
}

function reservationFromData(id, data) {
  return {
    ...data,
    id,
    guest: data.guestId || data.guest || '',
    listing: data.listingId || data.listing || '',
    in: data.in || '',
    out: data.out || '',
    paid: Number(data.paid) || 0,
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
}

export function watchWorkspaceReservations({ role, profileId, onChange, onError }) {
  let reservationsQuery;
  if (role === 'owner') {
    reservationsQuery = query(collection(db, COLLECTIONS.reservations), where('ownerId', '==', profileId));
  } else if (role === 'client') {
    reservationsQuery = query(collection(db, COLLECTIONS.reservations), where('guestId', '==', profileId));
  } else {
    reservationsQuery = collection(db, COLLECTIONS.reservations);
  }

  return onSnapshot(reservationsQuery, (snapshot) => {
    onChange(snapshot.docs.map((reservationDoc) => reservationFromData(
      reservationDoc.id,
      reservationDoc.data(),
    )));
  }, onError);
}

export async function createCloudReservation(reservation) {
  const createReservation = httpsCallable(functions, 'createReservation');
  const response = await createReservation({
    listingId: reservation.listing,
    guestId: reservation.guest,
    guestName: reservation.offlineGuestName || '',
    in: reservation.in,
    out: reservation.out,
    channel: reservation.channel,
    status: reservation.status,
    offlineBooking: Boolean(reservation.offlineBooking),
    request: reservation.request || '',
    guestCount: reservation.guestCount || 1,
  });
  return reservationFromData(response.data.id, response.data.reservation);
}

export async function updateCloudReservation(reservation, previous = {}) {
  const updateReservation = httpsCallable(functions, 'updateReservation');
  const allowedFields = [
    'tasks',
    'clientAction',
    'in',
    'out',
    'status',
    'paid',
    'paidStatus',
  ];
  const changes = Object.fromEntries(allowedFields
    .filter((field) => JSON.stringify(previous[field]) !== JSON.stringify(reservation[field]))
    .map((field) => [field, reservation[field]]));
  if (!Object.keys(changes).length) return;
  await updateReservation({ reservationId: reservation.id, changes });
}

export async function decideCloudReservation(reservationId, decision) {
  const decideReservation = httpsCallable(functions, 'decideReservation');
  const response = await decideReservation({ reservationId, decision });
  return reservationFromData(response.data.id, response.data.reservation);
}

export async function uploadImage(path, blob, contentType) {
  if (!auth.currentUser) throw new Error('Sign in before uploading images.');
  const imageRef = ref(storage, path);
  const result = await uploadBytes(imageRef, blob, { contentType });
  return getDownloadURL(result.ref);
}

export async function uploadDataUrl(path, dataUrl) {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error('Unable to prepare image for upload.');
  const blob = await response.blob();
  return uploadImage(path, blob, blob.type || 'image/jpeg');
}

// ——— Reservations ———
export async function fetchReservationsForListingIds(listingIds) {
  if (!listingIds?.length) return [];
  // Firestore 'in' supports max 30 values
  const chunk = listingIds.slice(0, 30);
  const q = query(collection(db, COLLECTIONS.reservations), where('listingId', 'in', chunk));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function fetchReservationsForGuest(guestId) {
  const q = query(collection(db, COLLECTIONS.reservations), where('guestId', '==', guestId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function saveReservation(reservation) {
  if (reservation.id) {
    const { id, ...rest } = reservation;
    await setDoc(doc(db, COLLECTIONS.reservations, id), { ...rest, updatedAt: serverTimestamp() }, { merge: true });
    return id;
  }
  const ref = await addDoc(collection(db, COLLECTIONS.reservations), {
    ...reservation,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

// ——— Subagents ———
export async function fetchSubagentsForOwner(ownerId) {
  const q = query(collection(db, COLLECTIONS.subagents), where('linkedOwnerId', '==', ownerId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function saveSubagent(subagent) {
  if (subagent.id) {
    const { id, ...rest } = subagent;
    await setDoc(doc(db, COLLECTIONS.subagents, id), { ...rest, updatedAt: serverTimestamp() }, { merge: true });
    return id;
  }
  const ref = await addDoc(collection(db, COLLECTIONS.subagents), {
    ...subagent,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

function isoDate(value) {
  if (typeof value === 'string') return value;
  return value?.toDate ? value.toDate().toISOString() : '';
}

function conversationFromSnapshot(snapshot) {
  const data = snapshot.data();
  const guestId = data.guestId || data.guestUid;
  const agentId = data.agentId || data.agentUid;
  const messages = Array.isArray(data.messages) ? data.messages : [];
  const updatedAt = isoDate(data.updatedAt);

  return {
    id: snapshot.id,
    guest: guestId,
    guestId,
    guestUid: data.guestUid || '',
    agentId,
    agentUid: data.agentUid || '',
    listingId: data.listingId || '',
    guestName: data.guestName || '',
    agentName: data.agentName || '',
    unreadAgent: Number.isInteger(data.unreadAgent) ? data.unreadAgent : Number(data.unread) || 0,
    unreadGuest: Number.isInteger(data.unreadGuest) ? data.unreadGuest : 0,
    unread: Number.isInteger(data.unreadAgent) ? data.unreadAgent : Number(data.unread) || 0,
    updatedAt,
    messages: messages.map((message, index) => ({
      id: message.id || `${snapshot.id}-message-${index}`,
      sender: message.sender || (message.fromRole === 'agent' ? 'agent' : message.from === 'agent' ? 'agent' : 'guest'),
      text: typeof message.text === 'string' ? message.text : '',
      createdAt: isoDate(message.createdAt || message.at),
      status: message.status || 'sent',
    })),
  };
}

/**
 * Listen to an authenticated user's conversations, matching both their Firebase
 * UID and optional Clariva profile ID so existing domain IDs remain routable.
 */
export function watchConversations({ role, uid, profileId, onChange, onError }) {
  const isAgent = role === 'agent' || role === 'subagent';
  const uidField = isAgent ? 'agentUid' : 'guestUid';
  const profileField = isAgent ? 'agentId' : 'guestId';
  const queries = [query(
    collection(db, COLLECTIONS.conversations),
    where(uidField, '==', uid),
  )];

  if (profileId && profileId !== uid) {
    queries.push(query(
      collection(db, COLLECTIONS.conversations),
      where(profileField, '==', profileId),
    ));
  }

  const snapshots = new Map();
  const unsubscribers = queries.map((conversationQuery) => onSnapshot(
    conversationQuery,
    (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'removed') snapshots.delete(change.doc.id);
        else snapshots.set(change.doc.id, conversationFromSnapshot(change.doc));
      });
      onChange([...snapshots.values()].sort((first, second) => (
        second.updatedAt.localeCompare(first.updatedAt)
      )));
    },
    onError,
  ));

  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

export async function sendConversationMessage({
  conversationId,
  senderRole,
  senderUid,
  senderProfileId,
  recipientUid,
  recipientProfileId,
  listingId = '',
  guestName = '',
  agentName = '',
  text,
}) {
  if (!conversationId || !senderUid || !senderProfileId || !recipientUid || !recipientProfileId) {
    throw new Error('Both conversation participants must be linked to Clariva accounts.');
  }
  if (!['agent', 'guest'].includes(senderRole) || !text.trim() || text.length > 2000) {
    throw new Error('Enter a valid message of 2,000 characters or fewer.');
  }

  const conversationRef = doc(db, COLLECTIONS.conversations, conversationId);
  const message = {
    id: `${senderUid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    sender: senderRole,
    text,
    createdAt: new Date().toISOString(),
    status: 'sent',
  };
  const guestIsSender = senderRole === 'guest';

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(conversationRef);
    if (snapshot.exists()) {
      const current = snapshot.data();
      if (
        (current.guestUid && current.guestUid !== (guestIsSender ? senderUid : recipientUid))
        || (current.agentUid && current.agentUid !== (guestIsSender ? recipientUid : senderUid))
        || (current.guestId && current.guestId !== (guestIsSender ? senderProfileId : recipientProfileId))
        || (current.agentId && current.agentId !== (guestIsSender ? recipientProfileId : senderProfileId))
      ) {
        throw new Error('This conversation is linked to a different guest or agent.');
      }

      transaction.update(conversationRef, {
        guestUid: current.guestUid || (guestIsSender ? senderUid : recipientUid),
        guestId: current.guestId || (guestIsSender ? senderProfileId : recipientProfileId),
        agentUid: current.agentUid || (guestIsSender ? recipientUid : senderUid),
        agentId: current.agentId || (guestIsSender ? recipientProfileId : senderProfileId),
        messages: [...(Array.isArray(current.messages) ? current.messages : []), message],
        lastMessage: text,
        unreadAgent: guestIsSender ? (Number(current.unreadAgent) || 0) + 1 : 0,
        unreadGuest: guestIsSender ? 0 : (Number(current.unreadGuest) || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    transaction.set(conversationRef, {
      guestUid: guestIsSender ? senderUid : recipientUid,
      guestId: guestIsSender ? senderProfileId : recipientProfileId,
      agentUid: guestIsSender ? recipientUid : senderUid,
      agentId: guestIsSender ? recipientProfileId : senderProfileId,
      listingId,
      guestName: guestIsSender ? guestName : '',
      agentName: guestIsSender ? '' : agentName,
      messages: [message],
      lastMessage: text,
      unreadAgent: guestIsSender ? 1 : 0,
      unreadGuest: guestIsSender ? 0 : 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function markConversationRead(conversationId, readerRole) {
  const conversationRef = doc(db, COLLECTIONS.conversations, conversationId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(conversationRef);
    if (!snapshot.exists()) return;
    transaction.update(conversationRef, {
      [readerRole === 'agent' ? 'unreadAgent' : 'unreadGuest']: 0,
      updatedAt: serverTimestamp(),
    });
  });
}

// ——— Health check ———
export async function firestorePing() {
  const ref = doc(db, '_health', 'ping');
  await setDoc(ref, { at: serverTimestamp(), ok: true }, { merge: true });
  const snap = await getDoc(ref);
  return snap.exists();
}
