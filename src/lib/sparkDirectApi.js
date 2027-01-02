/**
 * Direct Firestore implementations of Clariva's core workflows so the app runs
 * 100% on the Firebase Spark (free) plan with no Cloud Functions required.
 * Security is enforced by firestore.rules.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteUser } from 'firebase/auth';
import { auth, db } from './firebase';
import { COLLECTIONS } from './collections';

const nowIso = () => new Date().toISOString();
const randomToken = (len = 24) => {
  const bytes = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, len);
};

async function requireActor() {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('Please sign in first.');
  const snap = await getDoc(doc(db, COLLECTIONS.users, user.uid));
  const data = snap.exists() ? snap.data() : {};
  const role = data.role || 'client';
  const profileId = role === 'owner'
    ? (data.ownerProfileId || user.uid)
    : role === 'agent' || role === 'subagent'
      ? (data.agentProfileId || user.uid)
      : role === 'client'
        ? (data.guestProfileId || user.uid)
        : (data.fieldProfileId || user.uid);
  return { uid: user.uid, role, profileId, name: data.name || user.displayName || 'User' };
}

const VALID_NOTIFICATION_ROLES = new Set(['agent', 'owner', 'client', 'field']);
const VALID_NOTIFICATION_CATEGORIES = new Set(['bookings', 'messages', 'tasks', 'calendar', 'reviews', 'team']);

const safeDocSegment = (value, max = 64) => String(value || '')
  .replace(/[^A-Za-z0-9_-]/g, '_')
  .replace(/_+/g, '_')
  .slice(0, max) || 'item';

async function createBellNotification({ id = '', recipientRole, recipientId, category, title, body, view = '' }) {
  const normalizedRole = recipientRole === 'subagent' ? 'agent' : recipientRole;
  const normalizedCategory = VALID_NOTIFICATION_CATEGORIES.has(category) ? category : 'messages';
  if (!VALID_NOTIFICATION_ROLES.has(normalizedRole) || !recipientId || !title) return;
  const payload = {
    recipientRole: normalizedRole,
    recipientId,
    category: normalizedCategory,
    title: String(title).slice(0, 120),
    body: String(body || '').slice(0, 300),
    view,
    read: false,
    readAt: null,
    createdAt: nowIso(),
  };
  try {
    if (id) {
      const ref = doc(db, COLLECTIONS.notifications, id);
      await setDoc(ref, payload);
    } else {
      await addDoc(collection(db, COLLECTIONS.notifications), payload);
    }
  } catch {
    // Non-blocking best-effort notification on Spark (e.g. deterministic doc already delivered).
  }
}

async function lookupPublicProfileUid(role, profileId) {
  if (!profileId) return '';
  const isAgentRole = role === 'agent' || role === 'subagent';
  const roleMatches = (data) => (isAgentRole ? (data.role === 'agent' || data.role === 'subagent') : data.role === role);
  try {
    const snap = await getDocs(
      query(collection(db, COLLECTIONS.publicProfiles), where('profileId', '==', profileId)),
    );
    const match = snap.docs.find((entry) => roleMatches(entry.data()));
    if (match) return match.id;
    const direct = await getDoc(doc(db, COLLECTIONS.publicProfiles, profileId));
    if (direct.exists() && roleMatches(direct.data())) return direct.id;
  } catch {
    // Fallback handled by caller.
  }
  return '';
}

function nightsBetween(checkIn, checkOut) {
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.round((b - a) / 86400000);
}

// ——— Reservations ———
export async function createReservationDirect(payload) {
  const actor = await requireActor();
  const listingId = String(payload.listingId || payload.listing || '').trim();
  if (!listingId) throw new Error('Choose a property first.');
  const listingSnap = await getDoc(doc(db, COLLECTIONS.listings, listingId));
  if (!listingSnap.exists()) throw new Error('This listing is no longer available.');
  const listing = { id: listingSnap.id, ...listingSnap.data() };

  const checkIn = String(payload.in || '').trim();
  const checkOut = String(payload.out || '').trim();
  const nights = nightsBetween(checkIn, checkOut);
  if (nights <= 0) throw new Error('Check-out must be after check-in.');

  let partnerAgentId = '';
  let markupPercent = 0;
  if (payload.partnerOfferId) {
    const offerSnap = await getDoc(doc(db, COLLECTIONS.partnerOffers, payload.partnerOfferId));
    if (offerSnap.exists() && offerSnap.data().status === 'active') {
      partnerAgentId = offerSnap.data().agentId || '';
      markupPercent = Number(offerSnap.data().markupPercent) || 0;
    }
  }

  const baseRate = Number(listing.rate) || 0;
  const effectiveRate = markupPercent > 0 ? Math.round(baseRate * (1 + markupPercent / 100)) : baseRate;
  const cleaningFee = Number(listing.cleaningFee) || 0;
  const totalAmount = effectiveRate * nights + cleaningFee;
  const isInstant = Boolean(listing.instantBook) && !payload.offlineBooking;
  const status = payload.offlineBooking
    ? 'confirmed'
    : (['pending', 'confirmed'].includes(payload.status) ? payload.status : (isInstant ? 'confirmed' : 'pending'));

  const reservationDoc = {
    listingId,
    ownerId: listing.ownerId || '',
    agentId: listing.agentId || (actor.role === 'agent' || actor.role === 'subagent' ? actor.profileId : ''),
    partnerAgentId,
    partnerOfferId: payload.partnerOfferId || '',
    guestId: payload.guestId || (actor.role === 'client' ? actor.profileId : ''),
    offlineBooking: Boolean(payload.offlineBooking),
    offlineGuestName: String(payload.guestName || '').trim().slice(0, 120),
    in: checkIn,
    out: checkOut,
    nights,
    guestCount: Math.max(1, Number(payload.guestCount) || 1),
    channel: String(payload.channel || (payload.offlineBooking ? 'Offline' : 'Clariva')).slice(0, 60),
    status,
    request: String(payload.request || '').trim().slice(0, 1000),
    currency: listing.currency || 'NGN',
    baseRate,
    markupPercent,
    rate: effectiveRate,
    cleaningFee,
    paid: 0,
    totalAmount,
    paidStatus: 'pending',
    dateReserved: nowIso().slice(0, 10),
    tasks: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, COLLECTIONS.reservations), reservationDoc);

  if (listing.agentId && !payload.offlineBooking) {
    createBellNotification({
      recipientRole: 'agent',
      recipientId: listing.agentId,
      category: 'bookings',
      title: `New booking ${status === 'confirmed' ? 'confirmed' : 'request'} · ${listing.name}`,
      body: `${checkIn} → ${checkOut}`,
      view: 'reservations',
    });
  }
  if (listing.ownerId && !payload.offlineBooking) {
    createBellNotification({
      recipientRole: 'owner',
      recipientId: listing.ownerId,
      category: 'bookings',
      title: `New booking ${status === 'confirmed' ? 'confirmed' : 'request'} · ${listing.name}`,
      body: `${checkIn} → ${checkOut}`,
      view: 'owner-reservations',
    });
  }

  return { id: ref.id, reservation: { ...reservationDoc, createdAt: nowIso(), updatedAt: nowIso() } };
}

export async function updateReservationDirect(reservationId, changes = {}) {
  const actor = await requireActor();
  const ref = doc(db, COLLECTIONS.reservations, reservationId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Reservation not found.');
  const current = snap.data();

  const allowed = actor.role === 'client'
    ? ['status', 'clientAction']
    : ['tasks', 'clientAction', 'in', 'out', 'status', 'paid', 'paidStatus'];
  const patch = {};
  allowed.forEach((key) => {
    if (key in changes) patch[key] = changes[key];
  });
  if (patch.in || patch.out) {
    const nextIn = patch.in || current.in;
    const nextOut = patch.out || current.out;
    if (nightsBetween(nextIn, nextOut) <= 0) throw new Error('Check-out must be after check-in.');
  }
  patch.updatedAt = serverTimestamp();
  await updateDoc(ref, patch);
  return { id: reservationId, reservation: { ...current, ...patch, updatedAt: nowIso() } };
}

export async function decideReservationDirect(reservationId, decision) {
  await requireActor();
  const status = decision === 'approve' || decision === 'confirm' || decision === 'confirmed'
    ? 'confirmed'
    : decision === 'decline' || decision === 'declined'
      ? 'declined'
      : 'cancelled';
  const ref = doc(db, COLLECTIONS.reservations, reservationId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Reservation not found.');
  const current = snap.data();
  await updateDoc(ref, { status, updatedAt: serverTimestamp() });

  if (current.guestId) {
    try {
      await addDoc(collection(db, COLLECTIONS.clientNotifications), {
        guest: current.guestId,
        listingId: current.listingId || '',
        reservationId,
        title: `Booking ${status}`,
        body: `Your stay (${current.in} → ${current.out}) has been ${status}.`,
        read: false,
        createdAt: nowIso(),
      });
    } catch {
      // Best-effort client update feed.
    }
    createBellNotification({
      recipientRole: 'client',
      recipientId: current.guestId,
      category: 'bookings',
      title: `Your booking was ${status}`,
      body: `${current.in} → ${current.out}`,
      view: 'client-booking',
    });
  }

  return { id: reservationId, reservation: { ...current, status, updatedAt: nowIso() } };
}

// ——— Day rules & maintenance blocks ———
export async function getListingCalendarsDirect(listingIds = []) {
  const actor = await requireActor();
  const calendars = {};
  const unique = [...new Set(listingIds.filter(Boolean))];
  if (!unique.length) return calendars;

  const isManager = actor.role === 'owner' || actor.role === 'agent' || actor.role === 'subagent';
  const roleField = actor.role === 'owner' ? 'ownerId' : 'agentId';

  for (let i = 0; i < unique.length; i += 10) {
    const chunk = unique.slice(i, i + 10);
    chunk.forEach((id) => {
      calendars[id] = { manage: isManager, rules: [], maintenance: [], reserved: [] };
    });

    const ruleQuery = isManager
      ? query(collection(db, COLLECTIONS.dayRules), where('listing', 'in', chunk), where(roleField, '==', actor.profileId))
      : query(collection(db, COLLECTIONS.dayRules), where('listing', 'in', chunk), where('published', '==', true));
    // eslint-disable-next-line no-await-in-loop
    const rulesSnap = await getDocs(ruleQuery).catch(() => ({ docs: [] }));
    rulesSnap.docs.forEach((d) => {
      const data = { id: d.id, ...d.data() };
      if (calendars[data.listing]) calendars[data.listing].rules.push(data);
    });

    if (isManager) {
      const maintQuery = query(
        collection(db, COLLECTIONS.maintenanceBlocks),
        where('listing', 'in', chunk),
        where(roleField, '==', actor.profileId),
      );
      // eslint-disable-next-line no-await-in-loop
      const maintSnap = await getDocs(maintQuery).catch(() => ({ docs: [] }));
      maintSnap.docs.forEach((d) => {
        const data = { id: d.id, ...d.data() };
        if (calendars[data.listing]) calendars[data.listing].maintenance.push(data);
      });
    }
  }
  return calendars;
}

async function saveCalendarCollectionDirect(collectionName, { listingId, set = [], remove = [] }) {
  await requireActor();
  const listingSnap = await getDoc(doc(db, COLLECTIONS.listings, listingId));
  const listing = listingSnap.exists() ? listingSnap.data() : {};
  const batch = writeBatch(db);
  set.forEach((entry) => {
    const id = entry.id || `${collectionName}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    batch.set(doc(db, collectionName, id), {
      ...entry,
      id,
      listing: listingId,
      ownerId: listing.ownerId || '',
      agentId: listing.agentId || '',
      published: Boolean(listing.published),
      updatedAt: nowIso(),
    }, { merge: true });
  });
  remove.forEach((id) => {
    batch.delete(doc(db, collectionName, id));
  });
  await batch.commit();
  return { ok: true };
}

export const saveDayRulesDirect = (payload) => saveCalendarCollectionDirect(COLLECTIONS.dayRules, payload);
export const saveMaintenanceBlocksDirect = (payload) => saveCalendarCollectionDirect(COLLECTIONS.maintenanceBlocks, payload);

// ——— Owner <-> agent management links ———
export async function requestAgentManagementDirect({ agentId, listingIds, message = '' }) {
  const actor = await requireActor();
  if (actor.role !== 'owner') throw new Error('Only owners can request agent management.');
  const ids = [...new Set((listingIds || []).filter(Boolean))];
  if (!agentId || !ids.length) throw new Error('Choose an agent and at least one property.');
  const docData = {
    ownerId: actor.profileId,
    agentId,
    listingIds: ids,
    message: String(message || '').trim().slice(0, 600),
    status: 'pending',
    createdAt: nowIso(),
    respondedAt: null,
  };
  const ref = await addDoc(collection(db, COLLECTIONS.agentLinks), docData);
  createBellNotification({
    recipientRole: 'agent',
    recipientId: agentId,
    category: 'team',
    title: 'New management request',
    body: `${actor.name} asked you to manage ${ids.length} ${ids.length === 1 ? 'property' : 'properties'}.`,
    view: 'agent-owner-hub',
  });
  return { id: ref.id, link: { id: ref.id, ...docData } };
}

export async function cancelAgentLinkDirect(linkId) {
  await requireActor();
  await updateDoc(doc(db, COLLECTIONS.agentLinks, linkId), {
    status: 'cancelled',
    respondedAt: nowIso(),
  });
  return { ok: true };
}

export async function respondToAgentLinkDirect(linkId, accept) {
  const actor = await requireActor();
  const linkRef = doc(db, COLLECTIONS.agentLinks, linkId);
  const snap = await getDoc(linkRef);
  if (!snap.exists()) throw new Error('Management request not found.');
  const link = snap.data();
  const nextStatus = accept ? 'active' : 'declined';
  await updateDoc(linkRef, { status: nextStatus, respondedAt: nowIso() });

  if (accept && Array.isArray(link.listingIds)) {
    const batch = writeBatch(db);
    link.listingIds.forEach((listingId) => {
      batch.set(doc(db, COLLECTIONS.listings, listingId), { agentId: actor.profileId, updatedAt: serverTimestamp() }, { merge: true });
    });
    await batch.commit();
  }
  createBellNotification({
    recipientRole: 'owner',
    recipientId: link.ownerId,
    category: 'team',
    title: accept ? 'Agent accepted management request' : 'Agent declined management request',
    body: `${actor.name} ${accept ? 'accepted' : 'declined'} your request.`,
    view: 'owner-agent-hub',
  });
  return { ok: true, status: nextStatus };
}

// ——— Field-worker invites & team links ———
export async function createFieldInviteDirect({ label = '', roleTitle = 'On-site staff' }) {
  const actor = await requireActor();
  const token = randomToken(24);
  const inviteData = {
    token,
    inviterRole: actor.role,
    inviterId: actor.profileId,
    inviterName: actor.name,
    label: String(label || '').trim().slice(0, 80),
    roleTitle: String(roleTitle || 'On-site staff').trim().slice(0, 80),
    status: 'pending',
    createdAt: nowIso(),
  };
  await setDoc(doc(db, COLLECTIONS.invites, token), inviteData);
  return { id: token, ...inviteData };
}

export async function revokeFieldInviteDirect(inviteId) {
  await requireActor();
  await updateDoc(doc(db, COLLECTIONS.invites, inviteId), { status: 'revoked', revokedAt: nowIso() });
  return { ok: true };
}

export async function getFieldInviteDirect(token) {
  const snap = await getDoc(doc(db, COLLECTIONS.invites, String(token || '').trim()));
  if (!snap.exists()) return { invite: null };
  return { invite: { id: snap.id, ...snap.data() } };
}

export async function acceptFieldInviteDirect(token) {
  const actor = await requireActor();
  if (actor.role !== 'field') throw new Error('Sign in with an on-site worker account to accept this invite.');
  const inviteRef = doc(db, COLLECTIONS.invites, String(token || '').trim());
  const snap = await getDoc(inviteRef);
  if (!snap.exists()) throw new Error('This invite link is invalid.');
  const invite = snap.data();
  if (invite.status !== 'pending') throw new Error('This invite has already been used or cancelled.');

  await updateDoc(inviteRef, { status: 'accepted', acceptedByUid: actor.uid, acceptedAt: nowIso() });
  const linkData = {
    principalRole: invite.inviterRole,
    principalId: invite.inviterId,
    staffId: actor.profileId,
    staffUid: actor.uid,
    staffName: actor.name,
    roleTitle: invite.roleTitle || 'On-site staff',
    createdAt: nowIso(),
  };
  const linkId = `${invite.inviterRole}_${invite.inviterId}_${actor.profileId}`;
  await setDoc(doc(db, COLLECTIONS.fieldLinks, linkId), linkData);
  createBellNotification({
    recipientRole: invite.inviterRole,
    recipientId: invite.inviterId,
    category: 'team',
    title: `${actor.name} joined your on-site team`,
    body: invite.roleTitle || 'On-site staff',
    view: invite.inviterRole === 'owner' ? 'owner-field-team' : 'agent-field-team',
  });
  return { ok: true, linkId, link: { id: linkId, ...linkData } };
}

export async function removeFieldLinkDirect(linkId) {
  await requireActor();
  await deleteDoc(doc(db, COLLECTIONS.fieldLinks, linkId));
  return { ok: true, released: 0 };
}

// ——— Partner agent offers ———
export async function requestPartnershipDirect(listingId) {
  const actor = await requireActor();
  const listingSnap = await getDoc(doc(db, COLLECTIONS.listings, listingId));
  if (!listingSnap.exists()) throw new Error('Listing not found.');
  const listing = listingSnap.data();
  if (!listing.partnerOpen) throw new Error('This listing is not open to partner agents.');
  const offerData = {
    listingId,
    ownerId: listing.ownerId || '',
    agentId: actor.profileId,
    agentName: actor.name,
    status: 'pending',
    markupPercent: 0,
    maxMarkup: 0,
    createdAt: nowIso(),
  };
  const ref = await addDoc(collection(db, COLLECTIONS.partnerOffers), offerData);
  if (listing.ownerId) {
    createBellNotification({
      recipientRole: 'owner',
      recipientId: listing.ownerId,
      category: 'team',
      title: 'New partner agent request',
      body: `${actor.name} asked to list ${listing.name}.`,
      view: 'owner-partners',
    });
  }
  return { id: ref.id, offer: { id: ref.id, ...offerData } };
}

export async function answerPartnershipDirect({ offerId, approve, maxMarkup = 15 }) {
  await requireActor();
  const ref = doc(db, COLLECTIONS.partnerOffers, offerId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Partner request not found.');
  const offer = snap.data();
  const nextStatus = approve ? 'approved' : 'declined';
  const clampedMax = Math.max(0, Math.min(100, Number(maxMarkup) || 0));
  await updateDoc(ref, { status: nextStatus, maxMarkup: approve ? clampedMax : 0, respondedAt: nowIso() });
  createBellNotification({
    recipientRole: 'agent',
    recipientId: offer.agentId,
    category: 'team',
    title: approve ? 'Partner request approved' : 'Partner request declined',
    body: approve ? `Set your markup (up to ${clampedMax}%) to go live.` : 'Your request was declined by the owner.',
    view: 'partner-listings',
  });
  return { ok: true, status: nextStatus };
}

export async function setPartnerMarkupDirect({ offerId, percent }) {
  await requireActor();
  const ref = doc(db, COLLECTIONS.partnerOffers, offerId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Partner offer not found.');
  const offer = snap.data();
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 0 || value > Number(offer.maxMarkup || 100)) {
    throw new Error(`The owner allows up to ${offer.maxMarkup || 100}%.`);
  }
  await updateDoc(ref, { markupPercent: value, status: 'active', updatedAt: nowIso() });
  return { ok: true, markupPercent: value };
}

export async function changePartnershipDirect({ offerId, action }) {
  await requireActor();
  const statusMap = { pause: 'paused', resume: 'active', end: 'ended', revoke: 'ended' };
  const status = statusMap[action];
  if (!status) throw new Error('Unsupported partnership action.');
  await updateDoc(doc(db, COLLECTIONS.partnerOffers, offerId), { status, updatedAt: nowIso() });
  return { ok: true, status };
}

// ——— Stay & agent reviews ———
export async function submitStayReviewDirect({ reservationId, rating, comment = '' }) {
  const actor = await requireActor();
  const resSnap = await getDoc(doc(db, COLLECTIONS.reservations, reservationId));
  if (!resSnap.exists()) throw new Error('Reservation not found.');
  const stay = resSnap.data();
  const stars = Math.round(Number(rating));
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) throw new Error('Choose a rating between 1 and 5.');
  const reviewData = {
    reservationId,
    listing: stay.listingId,
    listingId: stay.listingId,
    ownerId: stay.ownerId || '',
    agentId: stay.agentId || '',
    guest: actor.profileId,
    guestName: actor.name,
    rating: stars,
    comment: String(comment || '').trim().slice(0, 1000),
    published: true,
    createdAt: nowIso(),
  };
  const ref = await addDoc(collection(db, COLLECTIONS.reviews), reviewData);
  return { id: ref.id, review: { id: ref.id, ...reviewData } };
}

export async function submitReviewResponseDirect({ reviewId, text }) {
  const actor = await requireActor();
  const reviewSnap = await getDoc(doc(db, COLLECTIONS.reviews, reviewId));
  if (!reviewSnap.exists()) throw new Error('Review not found.');
  const review = reviewSnap.data();
  const clean = String(text || '').trim().slice(0, 1000);
  if (!clean) throw new Error('Enter a response.');
  const responseData = {
    reviewId,
    listingId: review.listingId || review.listing || '',
    ownerId: review.ownerId || '',
    agentId: review.agentId || '',
    authorRole: actor.role,
    authorName: actor.name,
    text: clean,
    published: true,
    createdAt: nowIso(),
  };
  const ref = await addDoc(collection(db, COLLECTIONS.reviewResponses), responseData);
  return { id: ref.id, response: { id: ref.id, ...responseData } };
}

export async function saveAgentReviewDirect({ agentId, rating, text = '' }) {
  const actor = await requireActor();
  const stars = Math.round(Number(rating));
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) throw new Error('Choose a rating between 1 and 5.');
  const existingSnap = await getDocs(
    query(
      collection(db, COLLECTIONS.agentReviews),
      where('ownerId', '==', actor.profileId),
      where('agentId', '==', agentId),
    ),
  );
  if (!existingSnap.empty) {
    const existing = existingSnap.docs[0];
    await updateDoc(existing.ref, {
      rating: stars,
      text: String(text || '').trim().slice(0, 1000),
      updatedAt: nowIso(),
    });
    return { id: existing.id, updated: true };
  }
  const ref = await addDoc(collection(db, COLLECTIONS.agentReviews), {
    ownerId: actor.profileId,
    ownerName: actor.name,
    agentId,
    rating: stars,
    text: String(text || '').trim().slice(0, 1000),
    createdAt: nowIso(),
  });
  return { id: ref.id, updated: false };
}

export async function deleteAgentReviewDirect(reviewId) {
  await requireActor();
  await deleteDoc(doc(db, COLLECTIONS.agentReviews, reviewId));
  return { ok: true };
}

export async function replyToAgentReviewDirect({ reviewId, text }) {
  await requireActor();
  const clean = String(text || '').trim().slice(0, 1000);
  if (!clean) throw new Error('Enter a reply.');
  await updateDoc(doc(db, COLLECTIONS.agentReviews, reviewId), {
    reply: clean,
    repliedAt: nowIso(),
    updatedAt: nowIso(),
  });
  return { ok: true };
}

// ——— Scheduled messages (direct Firestore persistence) ———
export async function saveScheduledMessageDirect(record) {
  const actor = await requireActor();
  const id = record.id || `SCH-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const payload = {
    ...record,
    id,
    createdByUid: record.createdByUid || actor.uid,
    senderRole: record.senderRole || actor.role,
    ownerId: record.ownerId || (actor.role === 'owner' ? actor.profileId : ''),
    agentId: record.agentId || (actor.role === 'agent' || actor.role === 'subagent' ? actor.profileId : ''),
    body: String(record.body || '').slice(0, 2000),
    updatedAt: nowIso(),
  };
  await setDoc(doc(db, COLLECTIONS.scheduledMessages, id), payload, { merge: true });
  return payload;
}

export async function deleteScheduledMessageDirect(scheduleId) {
  await requireActor();
  await deleteDoc(doc(db, COLLECTIONS.scheduledMessages, scheduleId));
  return { ok: true };
}

/**
 * Delivers a fired scheduled message directly into Firestore so recipients on
 * other devices see it live in Messages (guests) or Notices (owners/agents),
 * plus the unified bell Notifications feed.
 */
export async function deliverScheduledMessageDirect({
  schedule,
  deliveryKey,
  targetType,
  recipientIds = [],
  listingId = '',
  listingAgentId = '',
  listingOwnerId = '',
  guestName = '',
  agentName = '',
  senderRole = '',
  senderId = '',
  senderName = '',
  renderedBody = '',
}) {
  const actor = await requireActor();
  const body = String(renderedBody || '').trim().slice(0, 2000);
  if (!body) throw new Error('Scheduled message text is empty.');
  const targets = [...new Set(recipientIds.filter(Boolean))];
  if (!targets.length) throw new Error('No recipient was resolved for this scheduled message.');

  const effectiveSenderRole = senderRole || actor.role;
  const effectiveSenderId = senderId || actor.profileId;
  const effectiveSenderName = senderName || actor.name;
  const safeKey = safeDocSegment(deliveryKey || `${schedule?.id || 'msg'}-${Date.now()}`, 80);
  const createdAt = nowIso();
  const title = String(schedule?.title || `Scheduled message from ${effectiveSenderName}`).slice(0, 120);

  if (targetType === 'guest') {
    const delivered = [];
    for (const guestId of targets) {
      const guestUid = await lookupPublicProfileUid('client', guestId);
      const effectiveAgentId = listingAgentId
        || ((actor.role === 'agent' || actor.role === 'subagent') ? actor.profileId : '');
      const agentUid = effectiveAgentId
        ? ((actor.role === 'agent' || actor.role === 'subagent') && effectiveAgentId === actor.profileId
          ? actor.uid
          : await lookupPublicProfileUid('agent', effectiveAgentId))
        : (actor.role === 'agent' || actor.role === 'subagent' ? actor.uid : '');
      const convId = `${guestId}:${effectiveAgentId || effectiveSenderId}`;
      const msgId = `sched-${safeKey}-${safeDocSegment(guestId, 32)}`;
      const msg = {
        id: msgId,
        sender: 'agent',
        senderRole: effectiveSenderRole,
        senderId: effectiveSenderId,
        senderName: effectiveSenderName,
        scheduledId: schedule?.id || '',
        scheduledTitle: title,
        text: body,
        createdAt,
        status: 'sent',
      };
      const convRef = doc(db, COLLECTIONS.conversations, convId);
      let wroteMessage = false;
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(convRef);
        if (snap.exists()) {
          const current = snap.data();
          const existingMessages = Array.isArray(current.messages) ? current.messages : [];
          if (existingMessages.some((m) => m?.id === msgId)) return;
          transaction.update(convRef, {
            guestUid: current.guestUid || guestUid || '',
            guestId: current.guestId || guestId,
            agentUid: current.agentUid || agentUid || '',
            agentId: current.agentId || effectiveAgentId || '',
            messages: [...existingMessages, msg],
            lastMessage: body,
            unreadGuest: (Number(current.unreadGuest) || 0) + 1,
            updatedAt: serverTimestamp(),
          });
          wroteMessage = true;
          return;
        }
        transaction.set(convRef, {
          guestUid: guestUid || '',
          guestId,
          agentUid: agentUid || ((actor.role === 'agent' || actor.role === 'subagent') ? actor.uid : ''),
          agentId: effectiveAgentId || '',
          listingId: listingId || '',
          guestName: guestName || '',
          agentName: agentName || effectiveSenderName,
          messages: [msg],
          lastMessage: body,
          unreadAgent: 0,
          unreadGuest: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        wroteMessage = true;
      });
      if (wroteMessage) {
        await createBellNotification({
          id: `NOTIF-${safeKey}-${safeDocSegment(guestId, 32)}`,
          recipientRole: 'client',
          recipientId: guestId,
          category: 'messages',
          title,
          body: body.slice(0, 140),
          view: 'client-messages',
        });
      }
      delivered.push({ channel: 'conversation', id: convId, guestId, wrote: wroteMessage, message: msg });
    }
    return { ok: true, channel: 'conversation', delivered };
  }

  if (targetType === 'owner' || targetType === 'agent') {
    const delivered = [];
    for (const targetId of targets) {
      const noticeId = `N-SCH-${safeKey}-${safeDocSegment(targetId, 32)}`;
      const noticeRef = doc(db, COLLECTIONS.notices, noticeId);
      const existing = await getDoc(noticeRef);
      const ownerId = targetType === 'owner'
        ? targetId
        : (actor.role === 'owner' ? actor.profileId : (schedule?.ownerId || listingOwnerId || ''));
      const agentId = targetType === 'agent'
        ? targetId
        : ((actor.role === 'agent' || actor.role === 'subagent') ? actor.profileId : (schedule?.agentId || listingAgentId || ''));
      const fromAgentId = (effectiveSenderRole === 'agent' || effectiveSenderRole === 'subagent')
        ? effectiveSenderId
        : '';
      const notice = {
        id: noticeId,
        ownerId,
        agentId,
        date: createdAt.slice(0, 10),
        createdAt,
        text: body,
        requestType: 'general',
        listingId: listingId || null,
        fromRole: effectiveSenderRole,
        fromAgentId,
        fromName: effectiveSenderName,
        kind: 'scheduled',
        scheduledId: schedule?.id || '',
        scheduledTitle: title,
        status: 'open',
        readByAgent: targetType !== 'agent',
        urgent: false,
        replies: [],
      };
      if (!existing.exists()) {
        await setDoc(noticeRef, notice);
        await createBellNotification({
          id: `NOTIF-${safeKey}-${safeDocSegment(targetId, 32)}`,
          recipientRole: targetType,
          recipientId: targetId,
          category: 'messages',
          title,
          body: body.slice(0, 140),
          view: targetType === 'owner' ? 'owner-notices' : 'agent-notices',
        });
      }
      delivered.push({ channel: 'notice', id: noticeId, targetId, wrote: !existing.exists(), notice });
    }
    return { ok: true, channel: 'notice', delivered };
  }

  throw new Error('Unsupported scheduled message target.');
}

// ——— Field worker direct Spark workspace (replaces getFieldWorkspace Cloud Function) ———
function scrubReservationForField(id, data = {}) {
  return {
    id,
    listingId: data.listingId || data.listing || '',
    listing: data.listingId || data.listing || '',
    ownerId: data.ownerId || '',
    agentId: data.agentId || '',
    in: data.in || '',
    out: data.out || '',
    status: data.status || 'confirmed',
    offlineBooking: Boolean(data.offlineBooking),
    maintenanceBlock: Boolean(data.maintenanceBlock),
    dayBlock: Boolean(data.dayBlock),
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
}

export async function getFieldWorkspaceDirect(explicitProfileId = '') {
  const actor = await requireActor();
  const staffId = explicitProfileId || actor.profileId;
  if (!staffId) return { listings: [], reservations: [] };

  const linksSnap = await getDocs(
    query(collection(db, COLLECTIONS.fieldLinks), where('staffId', '==', staffId)),
  );
  const links = linksSnap.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
  const ownerIds = [...new Set(links.filter((l) => l.principalRole === 'owner' && l.principalId).map((l) => l.principalId))];
  const agentIds = [...new Set(links.filter((l) => (l.principalRole === 'agent' || l.principalRole === 'subagent') && l.principalId).map((l) => l.principalId))];

  if (!ownerIds.length && !agentIds.length) {
    return { listings: [], reservations: [] };
  }

  const listingMap = new Map();
  const reservationMap = new Map();
  const queries = [
    ...ownerIds.map((ownerId) => ['ownerId', ownerId]),
    ...agentIds.map((agentId) => ['agentId', agentId]),
  ];

  for (const [field, value] of queries) {
    try {
      const [listingSnap, staySnap] = await Promise.all([
        getDocs(query(collection(db, COLLECTIONS.listings), where(field, '==', value))),
        getDocs(query(collection(db, COLLECTIONS.reservations), where(field, '==', value))),
      ]);
      listingSnap.docs.forEach((entry) => {
        const data = entry.data() || {};
        listingMap.set(entry.id, {
          id: entry.id,
          name: data.name || 'Property',
          type: data.type || '',
          ownerId: data.ownerId || '',
          agentId: data.agentId || '',
          photos: Array.isArray(data.photos) ? data.photos : [],
          guestGuide: data.guestGuide || undefined,
        });
      });
      staySnap.docs.forEach((entry) => {
        reservationMap.set(entry.id, scrubReservationForField(entry.id, entry.data() || {}));
      });
    } catch {
      // Skip any legacy random-ID team link denied by security rules.
    }
  }

  return {
    listings: [...listingMap.values()],
    reservations: [...reservationMap.values()],
  };
}

// ——— Account deletion on Spark (cleans up private settings & handles re-auth error cleanly) ———
export async function deleteMyAccountDirect() {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('Sign in before deleting your account.');
  const uid = user.uid;

  // Best-effort cleanup before deleting Auth so rules still authorize uid().
  try {
    await deleteDoc(doc(db, 'userSettings', uid));
  } catch {
    // Settings doc may not exist.
  }
  try {
    const profileRef = doc(db, COLLECTIONS.publicProfiles, uid);
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      const prev = snap.data() || {};
      await setDoc(profileRef, {
        role: prev.role || 'client',
        profileId: prev.profileId || uid,
        name: 'Deleted user',
        location: '',
        bio: '',
        photoURL: '',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Public profile may not exist.
  }

  try {
    await deleteUser(user);
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') {
      throw new Error('For security, please sign out, sign back in, and then delete your account.');
    }
    throw err;
  }
  return { ok: true };
}

// ——— Linked sub-agent account invites (second real Firebase Auth account with role 'agent') ———
export async function createSubagentInviteDirect({ ownerName = '' } = {}) {
  const actor = await requireActor();
  if (actor.role !== 'owner') throw new Error('Only owners can create a linked sub-agent account.');
  const token = randomToken(32);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const safeName = String(ownerName || actor.name || 'Owner').trim().slice(0, 120) || 'Owner';
  const payload = {
    token,
    ownerUid: actor.uid,
    ownerProfileId: actor.profileId,
    ownerName: safeName,
    status: 'pending',
    createdAt,
    expiresAt,
  };
  await setDoc(doc(db, COLLECTIONS.subagentInvites, token), payload);
  return payload;
}

export async function getSubagentInviteDirect(token) {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 16) return null;
  const snap = await getDoc(doc(db, COLLECTIONS.subagentInvites, clean));
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  if (data.status !== 'pending') return null;
  if (data.expiresAt && Date.parse(data.expiresAt) < Date.now()) return null;
  return { id: snap.id, ...data };
}

export async function acceptSubagentInviteDirect(token) {
  const actor = await requireActor();
  if (actor.role !== 'agent') throw new Error('Only an agent account can accept a sub-agent link.');
  const clean = String(token || '').trim();
  if (!clean || clean.length < 16) throw new Error('Invalid sub-agent link token.');
  const ref = doc(db, COLLECTIONS.subagentInvites, clean);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Sub-agent invite link was not found.');
  const data = snap.data() || {};
  if (data.status !== 'pending') return { id: snap.id, ...data };
  if (data.expiresAt && Date.parse(data.expiresAt) < Date.now()) {
    throw new Error('This sub-agent invite link has expired.');
  }
  const acceptedAt = nowIso();
  const acceptedByName = String(actor.name || 'Sub-agent').trim().slice(0, 120) || 'Sub-agent';
  await updateDoc(ref, {
    status: 'accepted',
    acceptedByUid: actor.uid,
    acceptedByAgentId: actor.profileId,
    acceptedByName,
    acceptedAt,
  });
  return {
    id: snap.id,
    ...data,
    status: 'accepted',
    acceptedByUid: actor.uid,
    acceptedByAgentId: actor.profileId,
    acceptedByName,
    acceptedAt,
  };
}

export async function listSubagentInvitesForOwnerDirect(ownerProfileId) {
  const actor = await requireActor();
  if (actor.role !== 'owner') return [];
  const targetOwnerId = ownerProfileId || actor.profileId;
  const q = query(collection(db, COLLECTIONS.subagentInvites), where('ownerProfileId', '==', targetOwnerId));
  const snap = await getDocs(q);
  return snap.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
}


