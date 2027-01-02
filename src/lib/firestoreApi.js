import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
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
import { shareFor, startPolling, watchMany } from './watchHelpers';
import {
  acceptFieldInviteDirect,
  answerPartnershipDirect,
  cancelAgentLinkDirect,
  changePartnershipDirect,
  createFieldInviteDirect,
  createReservationDirect,
  decideReservationDirect,
  deleteAgentReviewDirect,
  deleteMyAccountDirect,
  deleteScheduledMessageDirect,
  deliverScheduledMessageDirect,
  getFieldInviteDirect,
  getListingCalendarsDirect,
  removeFieldLinkDirect,
  replyToAgentReviewDirect,
  requestAgentManagementDirect,
  requestPartnershipDirect,
  respondToAgentLinkDirect,
  revokeFieldInviteDirect,
  saveAgentReviewDirect,
  saveDayRulesDirect,
  saveMaintenanceBlocksDirect,
  saveScheduledMessageDirect,
  setPartnerMarkupDirect,
  submitReviewResponseDirect,
  submitStayReviewDirect,
  updateReservationDirect,
} from './sparkDirectApi';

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

/**
 * Copies the part of an account other people may see (never the email) to publicProfiles, which is what agents and
 * owners search and what conversations look people up in. Safe to call again: it only restates the account.
 */
export async function syncPublicProfile(uid) {
  const snapshot = await getDoc(doc(db, COLLECTIONS.users, uid));
  if (!snapshot.exists()) return;
  const account = snapshot.data();
  const profileIdFor = {
    owner: account.ownerProfileId,
    agent: account.agentProfileId,
    subagent: account.agentProfileId,
    field: account.fieldProfileId,
    client: account.guestProfileId,
  };
  if (!profileIdFor[account.role] && !['owner', 'agent', 'subagent', 'field', 'client'].includes(account.role)) return;
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const rawPhoto = typeof account.photoURL === 'string' ? account.photoURL : '';
  const safePhoto = /^data:image\/(jpeg|png|webp);base64,/i.test(rawPhoto) && rawPhoto.length <= 65000
    ? rawPhoto
    : !/^data:/i.test(rawPhoto) ? text(rawPhoto, 600) : '';
  await setDoc(doc(db, COLLECTIONS.publicProfiles, uid), {
    role: account.role,
    profileId: profileIdFor[account.role] || uid,
    name: text(account.name, 120) || 'Unnamed',
    location: text(account.location, 120),
    bio: text(account.bio, 1000),
    photoURL: safePhoto,
    updatedAt: serverTimestamp(),
  });
}

export async function upsertUserProfile(uid, data) {
  await setDoc(
    doc(db, COLLECTIONS.users, uid),
    { ...data, updatedAt: serverTimestamp() },
    { merge: true },
  );
  // Keep what others see in step. A failure here must not undo the account change.
  try {
    await syncPublicProfile(uid);
  } catch (error) {
    console.error('The public profile could not be updated', error);
  }
}

export async function saveGuestBookmarks(uid, listingIds) {
  if (typeof uid !== 'string' || !uid || !Array.isArray(listingIds)
    || listingIds.length > 500
    || listingIds.some((listingId) => typeof listingId !== 'string' || !listingId)) {
    throw new Error('Saved listings could not be updated because the bookmark data is invalid.');
  }
  await updateDoc(doc(db, COLLECTIONS.users, uid), {
    savedListingIds: [...new Set(listingIds)],
    updatedAt: serverTimestamp(),
  });
}

export async function createSharedCatalogue(payload = null) {
  if (payload && typeof payload.token === 'string' && payload.token) {
    const { token, ...snapshot } = payload;
    await setDoc(doc(db, 'sharedCatalogues', token), {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return token;
  }
  const createCatalogue = httpsCallable(functions, 'createSharedCatalogue');
  const response = await createCatalogue();
  if (typeof response.data?.token !== 'string') {
    throw new Error('The catalogue link could not be created.');
  }
  return response.data.token;
}

export async function getSharedCatalogue(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{10,128}$/.test(token)) {
    throw new Error('This catalogue link is invalid.');
  }
  try {
    const snap = await getDoc(doc(db, 'sharedCatalogues', token));
    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data?.listings)) {
        return {
          title: typeof data.title === 'string' ? data.title : 'Shared stays',
          subtitle: typeof data.subtitle === 'string'
            ? data.subtitle
            : 'Browse this property catalogue and save places for later.',
          sharer: data.sharer || null,
          listings: data.listings,
        };
      }
    }
  } catch (readError) {
    // Fall through to legacy Cloud Function lookup if available.
    console.warn('Direct shared catalogue read failed, trying legacy function.', readError);
  }
  const fetchCatalogue = httpsCallable(functions, 'getSharedCatalogue');
  const response = await fetchCatalogue({ token });
  if (!Array.isArray(response.data?.listings)) {
    throw new Error('The shared catalogue could not be loaded.');
  }
  return response.data;
}

export async function findUserByProfileId(role, profileId) {
  if (!profileId) return null;
  if (!['agent', 'subagent', 'client'].includes(role)) {
    throw new Error('Only client and agent profiles can participate in conversations.');
  }
  const isAgent = role === 'agent' || role === 'subagent';
  const roleMatches = (data) => (isAgent ? data.role === 'agent' || data.role === 'subagent' : data.role === 'client');
  // Looked up in publicProfiles (name, place, role, ids), which anyone signed in may read; accounts hold emails and may not be.
  const snap = await getDocs(query(collection(db, COLLECTIONS.publicProfiles), where('profileId', '==', profileId)));
  const match = snap.docs.find((entry) => roleMatches(entry.data()));
  if (match) return { uid: match.id, ...match.data() };

  const direct = await getDoc(doc(db, COLLECTIONS.publicProfiles, profileId));
  return direct.exists() && roleMatches(direct.data()) && direct.data().profileId === profileId
    ? { uid: direct.id, ...direct.data() }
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

// Field workers may not query listings or stays: the server gives them their teams' homes and the stays there.
const fieldWorkspace = shareFor(async () => (await httpsCallable(functions, 'getFieldWorkspace')()).data || { listings: [], reservations: [] });

export function watchWorkspaceListings({ role, profileId, onChange, onError }) {
  if (role === 'field') {
    return startPolling(fieldWorkspace, (workspace) => onChange((workspace.listings || []).map((listing) => ({ ...listing }))), onError);
  }
  const listings = collection(db, COLLECTIONS.listings);
  let queries;
  if (role === 'owner') {
    queries = [query(listings, where('ownerId', '==', profileId))];
  } else if (role === 'client') {
    queries = [query(listings, where('published', '==', true))];
  } else {
    // An agent: the properties they manage, and the published ones open to partner agents.
    queries = [
      query(listings, where('agentId', '==', profileId)),
      query(listings, where('partnerOpen', '==', true), where('published', '==', true)),
    ];
  }
  return watchMany(queries, { subscribe: onSnapshot, map: (entry) => ({ id: entry.id, ...entry.data }) }, onChange, onError);
}

function taskFromSnapshot(snapshot) {
  const data = snapshot.data();
  return {
    ...data,
    id: snapshot.id,
    dueDate: data.dueDate || '',
    status: data.done ? 'done' : (data.status || 'open'),
    done: Boolean(data.done),
    createdAt: isoDate(data.createdAt),
    updatedAt: isoDate(data.updatedAt),
  };
}

export function watchOwnerTasks({ role, uid, profileId, onChange, onError }) {
  const constraints = role === 'owner'
    ? [where('ownerUid', '==', uid), where('ownerId', '==', profileId)]
    : [where('assigneeUid', '==', uid)];
  const taskQuery = query(collection(db, COLLECTIONS.ownerTasks), ...constraints);

  return onSnapshot(taskQuery, (snapshot) => {
    onChange(snapshot.docs.map(taskFromSnapshot));
  }, onError);
}

export async function saveOwnerTask(task) {
  const { id, ...data } = task;
  const taskRef = doc(db, COLLECTIONS.ownerTasks, id);
  await setDoc(taskRef, { ...data, updatedAt: serverTimestamp() }, { merge: false });
  return id;
}

export async function updateOwnerTask(taskId, changes) {
  await setDoc(
    doc(db, COLLECTIONS.ownerTasks, taskId),
    { ...changes, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

export async function deleteOwnerTask(taskId) {
  await deleteDoc(doc(db, COLLECTIONS.ownerTasks, taskId));
}

export function watchTaskNotifications({ uid, onChange, onError }) {
  const notificationsQuery = query(
    collection(db, COLLECTIONS.taskNotifications),
    where('recipientUid', '==', uid),
  );
  return onSnapshot(notificationsQuery, (snapshot) => {
    onChange(snapshot.docs.map((notificationDoc) => ({
      ...notificationDoc.data(),
      id: notificationDoc.id,
      createdAt: isoDate(notificationDoc.data().createdAt),
    })));
  }, onError);
}

export async function createTaskNotification({ taskId, recipientUid, title, body }) {
  const notificationRef = doc(collection(db, COLLECTIONS.taskNotifications));
  await setDoc(notificationRef, {
    taskId,
    recipientUid,
    title,
    body,
    read: false,
    createdAt: serverTimestamp(),
  });
}

export async function markTaskNotificationRead(notificationId) {
  await setDoc(
    doc(db, COLLECTIONS.taskNotifications, notificationId),
    { read: true },
    { merge: true },
  );
}

function ownerOnsiteThreadFromSnapshot(snapshot) {
  const data = snapshot.data();
  return {
    ...data,
    id: snapshot.id,
    messages: (Array.isArray(data.messages) ? data.messages : []).map((message, index) => ({
      ...message,
      id: message.id || `${snapshot.id}-message-${index}`,
      createdAt: isoDate(message.createdAt),
    })),
    createdAt: isoDate(data.createdAt),
    updatedAt: isoDate(data.updatedAt),
  };
}

export function watchOwnerOnsiteThreads({ role, uid, profileId, onChange, onError }) {
  if (!['owner', 'field'].includes(role) || !uid || !profileId) {
    throw new Error('Owner/on-site chat requires a signed-in owner or field account.');
  }
  const participantFields = role === 'owner'
    ? [['ownerUid', uid], ['ownerId', profileId]]
    : [['fieldUid', uid], ['fieldId', profileId]];
  const threadsQuery = query(
    collection(db, COLLECTIONS.ownerOnsiteThreads),
    ...participantFields.map(([field, value]) => where(field, '==', value)),
  );
  return onSnapshot(threadsQuery, (snapshot) => {
    onChange(snapshot.docs
      .map(ownerOnsiteThreadFromSnapshot)
      .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt)));
  }, onError);
}

export async function sendOwnerOnsiteMessage({
  threadId,
  senderRole,
  senderUid,
  senderId,
  senderName,
  ownerUid,
  ownerId,
  ownerName,
  fieldUid,
  fieldId,
  fieldName,
  listingId,
  listingName,
  text,
}) {
  const body = String(text || '').trim();
  if (!threadId || !senderUid || !ownerUid || !ownerId || !fieldUid || !fieldId || !listingId) {
    throw new Error('Choose a property and a linked on-site contact before sending.');
  }
  if (!['owner', 'field'].includes(senderRole) || senderUid !== (senderRole === 'owner' ? ownerUid : fieldUid)) {
    throw new Error('The signed-in account is not a participant in this on-site conversation.');
  }
  if (!body || body.length > 2000) {
    throw new Error('Enter a message of 2,000 characters or fewer.');
  }

  const threadRef = doc(db, COLLECTIONS.ownerOnsiteThreads, threadId);
  const message = {
    id: `${senderUid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    senderRole,
    senderUid,
    senderId,
    senderName,
    text: body,
    createdAt: new Date().toISOString(),
  };

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(threadRef);
    if (snapshot.exists()) {
      const current = snapshot.data();
      if (
        current.ownerUid !== ownerUid
        || current.ownerId !== ownerId
        || current.fieldUid !== fieldUid
        || current.fieldId !== fieldId
        || current.listingId !== listingId
      ) {
        throw new Error('This on-site conversation belongs to a different property or participant.');
      }
      if (!Array.isArray(current.messages)) {
        throw new Error('This on-site conversation has invalid message history.');
      }
      transaction.update(threadRef, {
        messages: [...current.messages, message],
        unreadOwner: senderRole === 'owner' ? 0 : (Number(current.unreadOwner) || 0) + 1,
        unreadField: senderRole === 'field' ? 0 : (Number(current.unreadField) || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    if (senderRole !== 'owner') {
      throw new Error('An owner must start an on-site conversation.');
    }
    transaction.set(threadRef, {
      ownerUid,
      ownerId,
      ownerName,
      fieldUid,
      fieldId,
      fieldName,
      listingId,
      listingName,
      messages: [message],
      unreadOwner: 0,
      unreadField: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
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
  if (role === 'field') {
    return startPolling(fieldWorkspace, (workspace) => onChange((workspace.reservations || []).map((stay) => reservationFromData(stay.id, stay))), onError);
  }
  const stays = collection(db, COLLECTIONS.reservations);
  let queries;
  if (role === 'owner') {
    queries = [query(stays, where('ownerId', '==', profileId))];
  } else if (role === 'client') {
    queries = [query(stays, where('guestId', '==', profileId))];
  } else {
    // An agent: stays on properties they manage, and stays that came through their partner offers.
    queries = [query(stays, where('agentId', '==', profileId)), query(stays, where('partnerAgentId', '==', profileId))];
  }
  return watchMany(queries, { subscribe: onSnapshot, map: (entry) => reservationFromData(entry.id, entry.data) }, onChange, onError);
}

export async function createCloudReservation(reservation) {
  const data = await createReservationDirect({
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
    partnerOfferId: reservation.partnerOfferId || undefined,
  });
  return reservationFromData(data.id, data.reservation);
}

export async function updateCloudReservation(reservation, previous = {}) {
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
  await updateReservationDirect(reservation.id, changes);
}

export async function decideCloudReservation(reservationId, decision) {
  const data = await decideReservationDirect(reservationId, decision);
  return reservationFromData(data.id, data.reservation);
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

// ——— Owner <-> agent management links (direct Firestore on Spark) ———
export const requestAgentManagementCloud = ({ agentId, listingIds, message }) => requestAgentManagementDirect({ agentId, listingIds, message });
export const cancelAgentLinkCloud = (linkId) => cancelAgentLinkDirect(linkId);
export const respondToAgentLinkCloud = (linkId, accept) => respondToAgentLinkDirect(linkId, accept);

/**
 * Other people's profiles for the directories owners and agents browse, from publicProfiles (name, place, photo; never
 * an email), which any signed-in person may read.
 */
export async function listAccountsByRole(role) {
  if (!['agent', 'owner'].includes(role)) throw new Error('Only agent and owner directories are available.');
  const snapshot = await getDocs(query(collection(db, COLLECTIONS.publicProfiles), where('role', '==', role)));
  return snapshot.docs.map((userDoc) => {
    const data = userDoc.data();
    return {
      id: data.profileId || userDoc.id,
      uid: userDoc.id,
      name: data.name || 'Unnamed',
      role: role === 'agent' ? 'Agent' : 'Owner',
      location: data.location || '',
      bio: data.bio || '',
      photoURL: data.photoURL || '',
    };
  });
}

// ——— Field-worker invites and team links (direct Firestore on Spark) ———
export const createFieldInviteCloud = ({ label, roleTitle }) => createFieldInviteDirect({ label, roleTitle });
export const revokeFieldInviteCloud = (inviteId) => revokeFieldInviteDirect(inviteId);
export const getFieldInviteCloud = (token) => getFieldInviteDirect(token);
export const acceptFieldInviteCloud = (token) => acceptFieldInviteDirect(token);
export const removeFieldLinkCloud = (linkId) => removeFieldLinkDirect(linkId);

// ——— Day rules and maintenance blocks (direct Firestore on Spark) ———
export const getListingCalendarsCloud = (listingIds) => getListingCalendarsDirect(listingIds);
export const saveDayRulesCloud = ({ listingId, set, remove }) => saveDayRulesDirect({ listingId, set, remove });
export const saveMaintenanceBlocksCloud = ({ listingId, set, remove }) => saveMaintenanceBlocksDirect({ listingId, set, remove });

// ——— Partner agents (direct Firestore on Spark) ———
export const requestPartnershipCloud = (listingId) => requestPartnershipDirect(listingId);
export const answerPartnershipCloud = ({ offerId, approve, maxMarkup }) => answerPartnershipDirect({ offerId, approve, maxMarkup });
export const setPartnerMarkupCloud = ({ offerId, percent }) => setPartnerMarkupDirect({ offerId, percent });
export const changePartnershipCloud = ({ offerId, action }) => changePartnershipDirect({ offerId, action });

// ——— Account deletion (direct client Auth delete on Spark) ———
export const deleteMyAccountCloud = () => deleteMyAccountDirect();

// ——— Reviews (direct Firestore on Spark) ———
export const submitStayReviewCloud = ({ reservationId, rating, comment }) => submitStayReviewDirect({ reservationId, rating, comment });
export const submitReviewResponseCloud = ({ reviewId, text }) => submitReviewResponseDirect({ reviewId, text });
export const saveAgentReviewCloud = ({ agentId, rating, text }) => saveAgentReviewDirect({ agentId, rating, text });
export const deleteAgentReviewCloud = (reviewId) => deleteAgentReviewDirect(reviewId);
export const replyToAgentReviewCloud = ({ reviewId, text }) => replyToAgentReviewDirect({ reviewId, text });

// ——— Scheduled & automatic messages (direct Firestore on Spark) ———
export const saveScheduledMessage = saveScheduledMessageDirect;
export const deleteScheduledMessage = deleteScheduledMessageDirect;
export const deliverScheduledMessage = deliverScheduledMessageDirect;
export function watchScheduledMessages({ role, uid, profileId, onChange, onError }) {
  const field = role === 'owner' ? 'ownerId' : 'agentId';
  const queries = [
    query(collection(db, COLLECTIONS.scheduledMessages), where('createdByUid', '==', uid)),
  ];
  if (profileId) {
    queries.push(query(collection(db, COLLECTIONS.scheduledMessages), where(field, '==', profileId)));
  }
  return watchMany(queries, { subscribe: onSnapshot, map: (entry) => ({ id: entry.id, ...entry.data }) }, onChange, onError);
}
