const crypto = require('crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore');

const ONESIGNAL_REST_API_KEY = defineSecret('ONESIGNAL_REST_API_KEY');
const {
  PlanError, planCancel, planRequest, planResponse,
} = require('./lib/links');
const fieldTeams = require('./lib/invites');
const partners = require('./lib/partners');
const pricing = require('./lib/pricing');
const records = require('./lib/records');

setGlobalOptions({ maxInstances: 20 });
initializeApp();
const db = getFirestore();

function requireAuth(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  if (request.auth.token && request.auth.token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Verify your email address before continuing.');
  }
  return request.auth.uid;
}

async function findAccountDoc(role, profileId) {
  if (typeof profileId !== 'string' || !profileId) return null;
  const normalizedRole = role === 'subagent' ? 'agent' : role;
  const direct = await db.collection('users').doc(profileId).get();
  if (direct.exists) {
    const dRole = direct.data().role === 'subagent' ? 'agent' : direct.data().role;
    if (dRole === normalizedRole) return { uid: direct.id, profile: direct.data() };
  }
  const field = {
    owner: 'ownerProfileId',
    agent: 'agentProfileId',
    client: 'guestProfileId',
    field: 'fieldProfileId',
  }[normalizedRole];
  if (!field) return null;
  const roles = normalizedRole === 'agent' ? ['agent', 'subagent'] : [normalizedRole];
  const found = await db.collection('users').where(field, '==', profileId).limit(3).get();
  const match = found.docs.find((entry) => roles.includes(entry.data().role));
  return match ? { uid: match.id, profile: match.data() } : null;
}

/** Creates server-side in-app notifications, honoring each recipient's own userSettings preferences. */
async function emitNotifications({
  recipients = [], category, title, body = '', view = '', dedupeKey = '', actor = null,
}) {
  try {
    const uniqueRecipients = recipients.filter((r) => r && r.role && r.id);
    if (!uniqueRecipients.length) return;
    const prefsByRecipient = {};
    const existingUnreadKeys = new Set();

    await Promise.all(uniqueRecipients.map(async (recipient) => {
      const role = recipient.role === 'subagent' ? 'agent' : recipient.role;
      const key = records.recipientKey(role, recipient.id);
      const account = await findAccountDoc(role, recipient.id);
      if (account) {
        const settingsSnap = await db.collection('userSettings').doc(account.uid).get();
        const notifPrefsMap = settingsSnap.exists ? settingsSnap.data().notifPrefsMap : {};
        prefsByRecipient[key] = records.resolveUserPrefs(notifPrefsMap, role, recipient.id);
      }
      if (dedupeKey) {
        const unreadSnap = await db.collection('notifications')
          .where('recipientRole', '==', role)
          .where('recipientId', '==', recipient.id)
          .where('dedupeKey', '==', dedupeKey)
          .limit(5)
          .get();
        if (unreadSnap.docs.some((docSnap) => docSnap.data().readAt === null)) {
          existingUnreadKeys.add(`${key}|${dedupeKey}`);
        }
      }
    }));

    const planned = records.planNotifications({
      recipients: uniqueRecipients,
      category,
      title,
      body,
      view,
      dedupeKey,
      actor,
      prefsByRecipient,
      existingUnreadKeys,
      now: new Date().toISOString(),
    });
    if (!planned.length) return;
    const batch = db.batch();
    planned.forEach(({ id, ...data }) => batch.set(db.collection('notifications').doc(id), data));
    await batch.commit();
  } catch (error) {
    console.error('emitNotifications failed', error);
  }
}

async function writeAudit(entry) {
  try {
    const record = records.buildAuditEntry({ ...entry, now: new Date().toISOString() });
    await db.collection('auditHistory').add(record);
  } catch (error) {
    console.error('writeAudit failed', error);
  }
}

async function getActor(uid) {
  const snapshot = await db.collection('users').doc(uid).get();
  if (!snapshot.exists) throw new HttpsError('permission-denied', 'Your account profile is missing.');
  const profile = snapshot.data();
  return {
    uid,
    role: profile.role,
    profileId: profile.role === 'client'
      ? profile.guestProfileId || uid
      : profile.role === 'field'
        ? profile.fieldProfileId || uid
        : profile.agentProfileId || profile.ownerProfileId || uid,
  };
}

function validDateRange(checkIn, checkOut) {
  if (typeof checkIn !== 'string'
    || typeof checkOut !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn)
    || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)
    || checkIn >= checkOut) return false;
  const parsedIn = new Date(`${checkIn}T00:00:00.000Z`);
  const parsedOut = new Date(`${checkOut}T00:00:00.000Z`);
  return parsedIn.toISOString().slice(0, 10) === checkIn
    && parsedOut.toISOString().slice(0, 10) === checkOut;
}

function rangesOverlap(firstIn, firstOut, secondIn, secondOut) {
  return firstIn < secondOut && firstOut > secondIn;
}

function canManageListing(actor, listing) {
  return (['agent', 'subagent'].includes(actor.role)
      && listing.agentId === actor.profileId)
    || (actor.role === 'owner'
      && (listing.ownerId === actor.profileId || listing.ownerUid === actor.uid));
}

async function assertNoOverlap(transaction, listingId, checkIn, checkOut, exceptId) {
  const query = db.collection('reservations').where('listingId', '==', listingId);
  const snapshot = await transaction.get(query);
  const conflict = snapshot.docs.some((reservationDoc) => {
    const reservation = reservationDoc.data();
    return reservationDoc.id !== exceptId
      && ['pending', 'confirmed'].includes(reservation.status)
      && rangesOverlap(checkIn, checkOut, reservation.in, reservation.out);
  });
  if (conflict) {
    throw new HttpsError('already-exists', 'Those dates overlap an existing booking. Choose another date range.');
  }
}

exports.createReservation = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const {
    listingId,
    guestId,
    guestName = '',
    in: checkIn,
    out: checkOut,
    channel = 'Direct',
    offlineBooking = false,
    request: guestRequest = '',
    guestCount = 1,
    partnerOfferId,
  } = request.data || {};

  if (!listingId || !validDateRange(checkIn, checkOut)
    || typeof guestRequest !== 'string' || guestRequest.length > 500
    || (guestName !== undefined && typeof guestName !== 'string')
    || (partnerOfferId !== undefined && (typeof partnerOfferId !== 'string' || !partnerOfferId || partnerOfferId.length > 128))
    || !Number.isInteger(guestCount) || guestCount < 1 || guestCount > 20) {
    throw new HttpsError('invalid-argument', 'Provide a listing, valid dates, and a valid guest count.');
  }
  if (checkIn < new Date().toISOString().slice(0, 10)) {
    throw new HttpsError('invalid-argument', 'Check-in dates must be today or later.');
  }
  if (offlineBooking && partnerOfferId) {
    throw new HttpsError('invalid-argument', 'Offline bookings cannot use a partner offer.');
  }
  if (offlineBooking && !['agent', 'subagent', 'owner'].includes(actor.role)) {
    throw new HttpsError('permission-denied', 'Only a host or agent can add an offline reservation.');
  }
  if (!offlineBooking && (actor.role !== 'client' || guestId !== actor.profileId)) {
    throw new HttpsError('permission-denied', 'You can only request a booking for your own client profile.');
  }
  const listingRef = db.collection('listings').doc(listingId);
  const reservationRef = db.collection('reservations').doc();
  let created;
  await db.runTransaction(async (transaction) => {
    const listingSnapshot = await transaction.get(listingRef);
    if (!listingSnapshot.exists) throw new HttpsError('not-found', 'This listing is no longer available.');
    const listing = listingSnapshot.data();
    if (offlineBooking ? !canManageListing(actor, listing) : listing.published === false) {
      throw new HttpsError('permission-denied', 'This listing is not available for this booking.');
    }

    await assertNoOverlap(transaction, listingId, checkIn, checkOut);
    // The server, not the browser, decides availability and price: blocked nights, maintenance, minimum stay.
    const [rulesSnapshot, blocksSnapshot] = await Promise.all([
      transaction.get(db.collection('dayRules').where('listing', '==', listingId)),
      transaction.get(db.collection('maintenanceBlocks').where('listing', '==', listingId)),
    ]);
    let booking;
    let partnerPart = null;
    const ruleDocs = rulesSnapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    try {
      booking = pricing.planBooking({
        listing: { ...listing, id: listingId },
        rules: ruleDocs,
        maintenance: blocksSnapshot.docs.map((entry) => entry.data()),
        checkIn,
        checkOut,
        isGuest: !offlineBooking,
      });
      if (partnerOfferId) {
        const offerSnapshot = await transaction.get(db.collection('partnerOffers').doc(partnerOfferId));
        const offer = offerSnapshot.exists ? { ...offerSnapshot.data(), id: offerSnapshot.id } : null;
        partnerPart = partners.planPartnerBooking({
          listing: { ...listing, id: listingId },
          offer,
          rules: ruleDocs,
          checkIn,
          checkOut,
        });
      }
    } catch (error) {
      throw failFrom(error);
    }
    const now = new Date().toISOString();
    created = {
      listingId,
      guestId: offlineBooking ? 'offline' : actor.profileId,
      guestUid: offlineBooking ? '' : uid,
      ...(offlineBooking ? { offlineGuestName: guestName.trim().slice(0, 100), offlineBooking: true } : {}),
      agentId: listing.agentId || '',
      ownerId: listing.ownerId || '',
      ...(partnerPart ? { partner: partnerPart.partner, partnerAgentId: partnerPart.partner.agentId } : {}),
      in: checkIn,
      out: checkOut,
      channel: offlineBooking ? 'Offline' : channel,
      status: offlineBooking ? 'confirmed' : 'pending',
      paid: 0,
      paidStatus: offlineBooking ? 'Offline' : 'Pending',
      currency: booking.currency,
      quote: partnerPart ? partnerPart.quote : booking.quote,
      dateReserved: true,
      request: guestRequest.trim() || (offlineBooking ? 'Offline reservation' : '—'),
      guestCount,
      tasks: [],
      createdAt: now,
      updatedAt: now,
    };
    transaction.set(reservationRef, created);
    transaction.update(listingRef, {
      bookingRevision: (Number(listing.bookingRevision) || 0) + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  const listingSnapAfter = await listingRef.get();
  const listingName = (listingSnapAfter.exists && listingSnapAfter.data().name) || 'a listing';
  await writeAudit({
    actorRole: actor.role,
    actorId: actor.profileId,
    entityType: 'reservation',
    entityId: reservationRef.id,
    listingId,
    ownerId: created.ownerId,
    agentId: created.agentId,
    action: offlineBooking ? 'offline-reservation-created' : 'booking-request-created',
    details: `${offlineBooking ? 'Offline reservation' : 'Booking request'} created for ${checkIn} to ${checkOut}`,
  });
  await emitNotifications({
    category: 'bookings',
    title: offlineBooking ? 'Offline reservation created' : 'New booking request',
    body: `${listingName} · ${checkIn} to ${checkOut}`,
    actor: { role: actor.role, id: actor.profileId },
    recipients: [
      created.agentId ? { role: 'agent', id: created.agentId, view: 'reservations' } : null,
      created.ownerId ? { role: 'owner', id: created.ownerId, view: 'owner-reservations' } : null,
      created.partnerAgentId ? { role: 'agent', id: created.partnerAgentId, view: 'partner-listings' } : null,
    ].filter(Boolean),
  });

  return { id: reservationRef.id, reservation: created };
});

exports.decideReservation = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reservationId, decision } = request.data || {};
  if (!reservationId || !['confirmed', 'rejected'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'Choose whether to accept or reject this request.');
  }
  if (!['agent', 'subagent', 'owner'].includes(actor.role)) {
    throw new HttpsError('permission-denied', 'Only the listing team can decide booking requests.');
  }

  const reservationRef = db.collection('reservations').doc(reservationId);
  let updated;
  await db.runTransaction(async (transaction) => {
    const reservationSnapshot = await transaction.get(reservationRef);
    if (!reservationSnapshot.exists) throw new HttpsError('not-found', 'This booking request no longer exists.');
    const reservation = reservationSnapshot.data();
    const listingRef = db.collection('listings').doc(reservation.listingId);
    const listingSnapshot = await transaction.get(listingRef);
    const listing = listingSnapshot.data() || {};
    if (!canManageListing(actor, listing)) {
      throw new HttpsError('permission-denied', 'You cannot manage this booking.');
    }
    if (reservation.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'This request has already been handled.');
    }

    if (decision === 'confirmed') {
      await assertNoOverlap(transaction, reservation.listingId, reservation.in, reservation.out, reservationId);
    }
    updated = { ...reservation, status: decision, updatedAt: new Date().toISOString() };
    transaction.update(reservationRef, updated);
    transaction.update(listingRef, {
      bookingRevision: (Number(listing.bookingRevision) || 0) + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  const actionWord = decision === 'confirmed' ? 'accepted' : 'rejected';
  await writeAudit({
    actorRole: actor.role,
    actorId: actor.profileId,
    entityType: 'reservation',
    entityId: reservationId,
    listingId: updated.listingId,
    ownerId: updated.ownerId,
    agentId: updated.agentId,
    action: `booking-request-${decision}`,
    details: `Booking request ${actionWord} for ${updated.in} to ${updated.out}`,
  });
  await emitNotifications({
    category: 'bookings',
    title: `Booking request ${actionWord}`,
    body: `${updated.in} to ${updated.out}`,
    actor: { role: actor.role, id: actor.profileId },
    recipients: [
      updated.guestId && updated.guestId !== 'offline' ? { role: 'client', id: updated.guestId, view: 'client-booking' } : null,
      updated.ownerId ? { role: 'owner', id: updated.ownerId, view: 'owner-reservations' } : null,
      updated.agentId ? { role: 'agent', id: updated.agentId, view: 'reservations' } : null,
    ].filter(Boolean),
  });

  return { id: reservationId, reservation: updated };
});

exports.updateReservation = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reservationId, changes } = request.data || {};
  if (!reservationId || !changes || typeof changes !== 'object') {
    throw new HttpsError('invalid-argument', 'A reservation and changes are required.');
  }

  const allowedFields = actor.role === 'client'
    ? ['clientAction']
    : actor.role === 'field'
      ? ['tasks']
      : ['tasks', 'clientAction', 'in', 'out', 'status', 'paid', 'paidStatus'];
  const changedFields = allowedFields.filter((field) => Object.hasOwn(changes, field));
  if (!changedFields.length || Object.keys(changes).some((field) => !allowedFields.includes(field)
    && !['id', 'guest', 'guestId', 'listing', 'listingId', 'ownerId', 'agentId', 'guestUid', 'createdAt', 'updatedAt'].includes(field))) {
    throw new HttpsError('invalid-argument', 'The requested reservation update contains unsupported fields.');
  }

  const reservationRef = db.collection('reservations').doc(reservationId);
  let updated;
  await db.runTransaction(async (transaction) => {
    const reservationSnapshot = await transaction.get(reservationRef);
    if (!reservationSnapshot.exists) throw new HttpsError('not-found', 'This reservation no longer exists.');
    const reservation = reservationSnapshot.data();
    const listingRef = db.collection('listings').doc(reservation.listingId);
    const listingSnapshot = await transaction.get(listingRef);
    const listing = listingSnapshot.data() || {};
    const isClientOwner = actor.role === 'client'
      && reservation.guestId === actor.profileId
      && changes.clientAction?.status === 'pending';
    const isHost = ['agent', 'subagent', 'owner'].includes(actor.role)
      && canManageListing(actor, listing);
    let isFieldWorker = false;
    if (actor.role === 'field') {
      const linksSnap = await transaction.get(db.collection('fieldLinks').where('staffId', '==', actor.profileId));
      const allowedHome = linksSnap.docs.some((docSnap) => (
        fieldTeams.homesFor(docSnap.data(), [{ ...listing, id: reservation.listingId }]).length > 0
      ));
      isFieldWorker = allowedHome;
    }
    if (!isClientOwner && !isHost && !isFieldWorker) {
      throw new HttpsError('permission-denied', 'You cannot update this reservation.');
    }
    if (isClientOwner && changedFields.some((field) => field !== 'clientAction')) {
      throw new HttpsError('permission-denied', 'Clients may only request a change or cancellation.');
    }
    if (isFieldWorker) {
      const currentTasks = Array.isArray(reservation.tasks) ? reservation.tasks : [];
      const nextTasks = changes.tasks;
      if (!Array.isArray(nextTasks) || nextTasks.length !== currentTasks.length) {
        throw new HttpsError('permission-denied', 'Field workers can only complete their assigned tasks.');
      }
      const allowedTaskKeys = new Set(['done', 'overdue', 'completionNote', 'completedAt', 'completedBy', 'proofPhotos']);
      let anyChanged = false;
      for (let i = 0; i < currentTasks.length; i += 1) {
        const before = currentTasks[i] || {};
        const after = nextTasks[i] || {};
        if (JSON.stringify(before) === JSON.stringify(after)) continue;
        anyChanged = true;
        if (before.assignee !== actor.profileId) {
          throw new HttpsError('permission-denied', 'You can only complete tasks assigned to you.');
        }
        const changedKeys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
          .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
        if (changedKeys.some((key) => !allowedTaskKeys.has(key)) || after.done !== true) {
          throw new HttpsError('permission-denied', 'Field workers can only mark their assigned tasks as done.');
        }
        if (after.proofPhotos !== undefined && (!Array.isArray(after.proofPhotos) || after.proofPhotos.length > 5)) {
          throw new HttpsError('invalid-argument', 'Attach up to 5 proof photos.');
        }
      }
      if (!anyChanged) {
        throw new HttpsError('invalid-argument', 'No task updates were provided.');
      }
    }
    if (isClientOwner) {
      const action = changes.clientAction;
      if (!['cancellation', 'date-change'].includes(action.type)
        || typeof action.requestedAt !== 'string'
        || (action.type === 'date-change'
          && (!validDateRange(action.in, action.out)
            || action.in < new Date().toISOString().slice(0, 10)))) {
        throw new HttpsError('invalid-argument', 'Provide a valid cancellation or date-change request.');
      }
    }
    if (isHost && changedFields.includes('status')
      && !['pending', 'confirmed', 'rejected', 'cancelled'].includes(changes.status)) {
      throw new HttpsError('invalid-argument', 'Choose a valid reservation status.');
    }
    if (isHost && changedFields.includes('tasks')
      && (!Array.isArray(changes.tasks) || changes.tasks.length > 100
        || changes.tasks.some((task) => !task || typeof task.t !== 'string' || typeof task.done !== 'boolean'))) {
      throw new HttpsError('invalid-argument', 'Reservation tasks have an invalid format.');
    }
    if (isHost && changedFields.includes('clientAction')
      && !['approved', 'rejected', 'pending'].includes(changes.clientAction?.status)) {
      throw new HttpsError('invalid-argument', 'Choose a valid client request status.');
    }

    updated = { ...reservation };
    changedFields.forEach((field) => { updated[field] = changes[field]; });
    updated.updatedAt = new Date().toISOString();
    if (changedFields.includes('clientAction') && changes.clientAction?.type === 'date-change') {
      if (!validDateRange(changes.clientAction.in, changes.clientAction.out)) {
        throw new HttpsError('invalid-argument', 'Choose a valid date range.');
      }
    }

    if (!isFieldWorker) {
      const nextIn = updated.status === 'confirmed' || updated.status === 'pending'
        ? updated.in
        : '';
      const datesChanged = updated.in !== reservation.in || updated.out !== reservation.out;
      const activatesReservation = ['confirmed', 'pending'].includes(updated.status)
        && (reservation.status !== updated.status || datesChanged);
      if (activatesReservation && nextIn) {
        await assertNoOverlap(transaction, reservation.listingId, updated.in, updated.out, reservationId);
        if (datesChanged) {
          const [rulesSnapshot, blocksSnapshot] = await Promise.all([
            transaction.get(db.collection('dayRules').where('listing', '==', reservation.listingId)),
            transaction.get(db.collection('maintenanceBlocks').where('listing', '==', reservation.listingId)),
          ]);
          try {
            pricing.planBooking({
              listing: { ...listing, id: reservation.listingId },
              rules: rulesSnapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
              maintenance: blocksSnapshot.docs.map((entry) => entry.data()),
              checkIn: updated.in,
              checkOut: updated.out,
              isGuest: false,
            });
          } catch (error) {
            throw failFrom(error);
          }
        }
        transaction.update(listingRef, {
          bookingRevision: (Number(listing.bookingRevision) || 0) + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
    transaction.update(reservationRef, updated);
  });

  const actorRef = { role: actor.role, id: actor.profileId };
  if (actor.role === 'field') {
    await writeAudit({
      actorRole: actor.role,
      actorId: actor.profileId,
      entityType: 'task',
      entityId: reservationId,
      listingId: updated.listingId,
      ownerId: updated.ownerId,
      agentId: updated.agentId,
      action: 'field-task-completed',
      details: 'Field worker completed an assigned stay task',
    });
    await emitNotifications({
      category: 'tasks',
      title: 'Stay task completed',
      body: `${updated.in} to ${updated.out}`,
      actor: actorRef,
      recipients: [
        updated.ownerId ? { role: 'owner', id: updated.ownerId, view: 'owner-reservations' } : null,
        updated.agentId ? { role: 'agent', id: updated.agentId, view: 'reservations' } : null,
      ].filter(Boolean),
    });
  } else if (changedFields.includes('clientAction') && updated.clientAction) {
    const action = updated.clientAction;
    if (action.status === 'pending') {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'reservation',
        entityId: reservationId,
        listingId: updated.listingId,
        ownerId: updated.ownerId,
        agentId: updated.agentId,
        action: action.type === 'cancellation' ? 'cancellation-request-created' : 'date-change-request-created',
        details: `Client requested ${action.type} for ${updated.in} to ${updated.out}`,
      });
      await emitNotifications({
        category: 'bookings',
        title: action.type === 'cancellation' ? 'Cancellation requested' : 'Date change requested',
        body: `${updated.in} to ${updated.out}`,
        actor: actorRef,
        recipients: [
          updated.agentId ? { role: 'agent', id: updated.agentId, view: 'reservations' } : null,
          updated.ownerId ? { role: 'owner', id: updated.ownerId, view: 'owner-reservations' } : null,
        ].filter(Boolean),
      });
    } else if (['approved', 'rejected'].includes(action.status)) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'reservation',
        entityId: reservationId,
        listingId: updated.listingId,
        ownerId: updated.ownerId,
        agentId: updated.agentId,
        action: `${action.type}-${action.status}`,
        details: `${action.type} request ${action.status}`,
      });
      await emitNotifications({
        category: 'bookings',
        title: action.type === 'cancellation' ? `Cancellation ${action.status}` : `Date change ${action.status}`,
        body: `${updated.in} to ${updated.out}`,
        actor: actorRef,
        recipients: [
          updated.guestId && updated.guestId !== 'offline' ? { role: 'client', id: updated.guestId, view: 'client-booking' } : null,
          updated.ownerId ? { role: 'owner', id: updated.ownerId, view: 'owner-reservations' } : null,
        ].filter(Boolean),
      });
    }
  } else if (changedFields.includes('tasks') && actor.role !== 'field') {
    const assignees = [...new Set((updated.tasks || []).map((t) => t.assignee).filter(Boolean))];
    if (assignees.length) {
      await emitNotifications({
        category: 'tasks',
        title: 'Stay task updated',
        body: `${updated.in} to ${updated.out}`,
        actor: actorRef,
        dedupeKey: `task:${reservationId}`,
        recipients: assignees.map((id) => ({ role: 'field', id, view: 'field-today' })),
      });
    }
  }

  return { id: reservationId, reservation: updated };
});

exports.createSharedCatalogue = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  if (!['agent', 'subagent', 'owner'].includes(actor.role)) {
    throw new HttpsError('permission-denied', 'Only owners and agents can share a catalogue.');
  }

  const creatorRole = actor.role === 'owner' ? 'owner' : 'agent';
  const listingField = creatorRole === 'owner' ? 'ownerId' : 'agentId';
  const listings = await db.collection('listings')
    .where(listingField, '==', actor.profileId)
    .get();
  if (!listings.docs.some((listing) => listing.data().published !== false)) {
    throw new HttpsError('failed-precondition', 'Add a published listing before sharing your catalogue.');
  }

  const existing = await db.collection('sharedCatalogues')
    .where('creatorUid', '==', uid)
    .get();
  const matchingShare = existing.docs.find((share) => (
    share.data().creatorRole === creatorRole
    && share.data().profileId === actor.profileId
  ));
  if (matchingShare) {
    await matchingShare.ref.update({ updatedAt: new Date().toISOString() });
    return { token: matchingShare.id };
  }

  const share = await db.collection('sharedCatalogues').add({
    creatorUid: uid,
    creatorRole,
    profileId: actor.profileId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return { token: share.id };
});

exports.getSharedCatalogue = onCall(async (request) => {
  const { token } = request.data || {};
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{10,128}$/.test(token)) {
    throw new HttpsError('invalid-argument', 'This catalogue link is invalid.');
  }

  const share = await db.collection('sharedCatalogues').doc(token).get();
  if (!share.exists) {
    throw new HttpsError('not-found', 'This catalogue link is no longer available.');
  }

  const { creatorUid, creatorRole, profileId } = share.data();
  if (!['agent', 'owner'].includes(creatorRole) || typeof profileId !== 'string') {
    throw new HttpsError('failed-precondition', 'This catalogue link is no longer available.');
  }
  const listingField = creatorRole === 'owner' ? 'ownerId' : 'agentId';
  const listings = await db.collection('listings')
    .where(listingField, '==', profileId)
    .get();

  let sharer = {
    role: creatorRole,
    name: creatorRole === 'owner' ? 'Property Owner' : 'Property Agent',
    headline: '',
    location: '',
    bio: '',
    photoURL: '',
  };
  let hasNamedSharer = false;
  if (typeof creatorUid === 'string' && creatorUid) {
    try {
      const publicDoc = await db.collection('publicProfiles').doc(creatorUid).get();
      if (publicDoc.exists) {
        const data = publicDoc.data() || {};
        const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
        const rawPhoto = typeof data.photoURL === 'string' ? data.photoURL : '';
        const safePhoto = /^data:image\/(jpeg|png|webp);base64,/i.test(rawPhoto) && rawPhoto.length <= 65000
          ? rawPhoto
          : !/^data:/i.test(rawPhoto) && /^https?:\/\//i.test(rawPhoto)
            ? rawPhoto.slice(0, 600)
            : '';
        const resolvedName = clean(data.name, 120);
        hasNamedSharer = Boolean(resolvedName);
        sharer = {
          role: creatorRole,
          name: resolvedName || sharer.name,
          headline: clean(data.headline || data.serviceAreas, 160),
          location: clean(data.location, 120),
          bio: clean(data.bio, 360),
          photoURL: safePhoto,
        };
      }
    } catch (profileError) {
      console.warn('Could not load shared catalogue sharer profile', profileError);
    }
  }

  const publishedListings = listings.docs
    .map((listing) => ({ id: listing.id, ...listing.data() }))
    .filter((listing) => listing.published !== false)
    .map((listing) => ({
      id: listing.id,
      name: typeof listing.name === 'string' ? listing.name : 'Stay',
      type: typeof listing.type === 'string' ? listing.type : 'Property',
      rate: Number(listing.rate) || 0,
      currency: listing.currency === 'NGN' ? 'NGN' : 'USD',
      location: typeof listing.location === 'string'
        ? listing.location
        : typeof listing.area === 'string' ? listing.area : '',
      ...(typeof listing.occ === 'string' ? { occ: listing.occ } : {}),
      amenities: Array.isArray(listing.amenities)
        ? listing.amenities.filter((amenity) => typeof amenity === 'string').slice(0, 20)
        : [],
      photos: Array.isArray(listing.photos)
        ? listing.photos.slice(0, 20).map((photo) => ({
          type: photo?.type === 'image' ? 'image' : 'placeholder',
          ...(typeof photo?.src === 'string' ? { src: photo.src } : {}),
          ...(typeof photo?.label === 'string' ? { label: photo.label } : {}),
        }))
        : [],
    }));

  return {
    title: hasNamedSharer ? `${sharer.name}’s stays` : 'Shared stays',
    subtitle: 'Browse this property catalogue and save places for later.',
    sharer,
    listings: publishedListings,
  };
});

// ——— Owner <-> agent management links ———
// Clients can read their own links but never write them: every change goes through these functions,
// because accepting a request also changes the owner's listings, which an agent may not write directly.

function failFrom(error) {
  if (error instanceof HttpsError) return error;
  if (error instanceof PlanError) return new HttpsError(error.code, error.message);
  throw error;
}

async function agentExists(agentId) {
  const direct = await db.collection('users').doc(agentId).get();
  if (direct.exists && direct.data().role === 'agent') return true;
  const byProfile = await db.collection('users').where('agentProfileId', '==', agentId).limit(1).get();
  return byProfile.docs.some((entry) => entry.data().role === 'agent');
}

exports.requestAgentManagement = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { agentId, listingIds, message } = request.data || {};
  try {
    const listingsById = {};
    if (Array.isArray(listingIds) && listingIds.length <= 25) {
      const snapshots = await Promise.all(listingIds.filter((id) => typeof id === 'string' && id)
        .map((id) => db.collection('listings').doc(id).get()));
      snapshots.forEach((entry) => { if (entry.exists) listingsById[entry.id] = entry.data(); });
    }
    const existing = await db.collection('agentLinks').where('ownerId', '==', actor.profileId).get();
    const linkRef = db.collection('agentLinks').doc();
    const link = planRequest({
      actor,
      agentId,
      listingIds,
      message,
      listingsById,
      existingLinks: existing.docs.map((entry) => entry.data()),
      agentExists: typeof agentId === 'string' && agentId ? await agentExists(agentId) : false,
      now: new Date().toISOString(),
      newId: linkRef.id,
    });
    await linkRef.set(link);
    await emitNotifications({
      category: 'team',
      title: 'New management request',
      body: `You were asked to manage ${link.listingIds.length} ${link.listingIds.length === 1 ? 'property' : 'properties'}`,
      actor: { role: actor.role, id: actor.profileId },
      recipients: [{ role: 'agent', id: link.agentId, view: 'agent-owner-hub' }],
    });
    return { id: linkRef.id };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.cancelAgentLink = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { linkId } = request.data || {};
  if (typeof linkId !== 'string' || !linkId) throw new HttpsError('invalid-argument', 'Choose a request to cancel.');
  const linkRef = db.collection('agentLinks').doc(linkId);
  try {
    let cancelledLink = null;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(linkRef);
      cancelledLink = snapshot.exists ? snapshot.data() : null;
      const change = planCancel({
        actor, link: cancelledLink, now: new Date().toISOString(),
      });
      transaction.update(linkRef, change);
    });
    if (cancelledLink) {
      await Promise.all((cancelledLink.listingIds || []).map((id) => writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: id,
        listingId: id,
        ownerId: cancelledLink.ownerId || '',
        agentId: cancelledLink.agentId || '',
        action: 'agent-link-cancelled',
        details: cancelledLink.status === 'active' ? 'Owner ended management link' : 'Owner cancelled management request',
      })));
      await emitNotifications({
        category: 'team',
        title: cancelledLink.status === 'active' ? 'Management link ended' : 'Management request cancelled',
        body: (cancelledLink.listingIds || []).length === 1 ? '1 property' : `${(cancelledLink.listingIds || []).length} properties`,
        actor: { role: actor.role, id: actor.profileId },
        recipients: [{ role: 'agent', id: cancelledLink.agentId, view: 'agent-owner-hub' }],
      });
    }
    return { ok: true };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.respondToAgentLink = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { linkId, accept } = request.data || {};
  if (typeof linkId !== 'string' || !linkId || typeof accept !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Choose a request and whether to accept it.');
  }
  const linkRef = db.collection('agentLinks').doc(linkId);
  try {
    let resolvedLink = null;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(linkRef);
      const link = snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
      resolvedLink = link;
      const listingsById = {};
      let ownerLinks = [];
      if (link && accept) {
        const listingSnapshots = await Promise.all((link.listingIds || []).map((id) => transaction.get(db.collection('listings').doc(id))));
        listingSnapshots.forEach((entry) => { if (entry.exists) listingsById[entry.id] = entry.data(); });
        const pending = await transaction.get(db.collection('agentLinks')
          .where('ownerId', '==', link.ownerId).where('status', '==', 'pending'));
        ownerLinks = pending.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
      }
      const now = new Date().toISOString();
      const plan = planResponse({
        actor, link, accept, listingsById, ownerLinks, now,
      });
      transaction.update(linkRef, plan.linkUpdate);
      plan.listingUpdates.forEach(({ id, agentId }) => transaction.update(db.collection('listings').doc(id), { agentId, updatedAt: now }));
      plan.endedLinkIds.forEach((id) => transaction.update(db.collection('agentLinks').doc(id), { status: 'ended', respondedAt: now }));
    });
    if (resolvedLink) {
      if (accept) {
        await Promise.all((resolvedLink.listingIds || []).map((id) => writeAudit({
          actorRole: actor.role,
          actorId: actor.profileId,
          entityType: 'listing',
          entityId: id,
          listingId: id,
          ownerId: resolvedLink.ownerId,
          agentId: resolvedLink.agentId,
          action: 'agent-assigned',
          details: 'Agent accepted management request',
        })));
      }
      await emitNotifications({
        category: 'team',
        title: accept ? 'Agent accepted your request' : 'Agent declined your request',
        body: (resolvedLink.listingIds || []).length === 1 ? '1 property' : `${(resolvedLink.listingIds || []).length} properties`,
        actor: { role: actor.role, id: actor.profileId },
        recipients: [{ role: 'owner', id: resolvedLink.ownerId, view: 'owner-agent-hub' }],
      });
    }
    return { ok: true };
  } catch (error) {
    throw failFrom(error);
  }
});

// ——— Field-worker invites and team links ———
// Every field worker has their own account. Invites and links are read by the people involved and changed
// only by these functions, because joining or leaving a team touches several people's documents.

async function findAccount(role, profileId) {
  if (typeof profileId !== 'string' || !profileId) return null;
  const direct = await db.collection('users').doc(profileId).get();
  if (direct.exists && direct.data().role === role) return direct.data();
  const field = { owner: 'ownerProfileId', agent: 'agentProfileId', field: 'fieldProfileId' }[role];
  const found = await db.collection('users').where(field, '==', profileId).limit(1).get();
  return found.empty ? null : found.docs[0].data();
}

const safeIdPart = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, '_');
const validToken = (token) => typeof token === 'string' && token.length >= 20 && token.length <= 64;
async function inviteByToken(token) {
  const found = await db.collection('invites').where('token', '==', token).limit(1).get();
  return found.empty ? null : found.docs[0];
}

exports.createFieldInvite = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { label, roleTitle } = request.data || {};
  try {
    const ref = db.collection('invites').doc();
    const invite = fieldTeams.planCreateInvite({
      actor, label, roleTitle, token: crypto.randomBytes(18).toString('base64url'), now: new Date().toISOString(),
    });
    await ref.set(invite);
    return { id: ref.id, ...invite };
  } catch (error) {
    throw failFrom(error);
  }
});

// Anyone holding the link may look at it, signed in or not, so this returns nothing that identifies an account.
exports.getFieldInvite = onCall(async (request) => {
  const { token } = request.data || {};
  if (!validToken(token)) throw new HttpsError('not-found', 'This invite link is not valid.');
  try {
    const snapshot = await inviteByToken(token);
    const invite = snapshot ? snapshot.data() : null;
    const inviter = invite ? await findAccount(invite.inviterRole, invite.inviterId) : null;
    return fieldTeams.planGetInvite({ invite, inviterName: inviter && inviter.name, now: new Date().toISOString() });
  } catch (error) {
    throw failFrom(error);
  }
});

exports.revokeFieldInvite = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { inviteId } = request.data || {};
  if (typeof inviteId !== 'string' || !inviteId) throw new HttpsError('invalid-argument', 'Choose an invite to cancel.');
  const ref = db.collection('invites').doc(inviteId);
  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      transaction.update(ref, fieldTeams.planRevokeInvite({ actor, invite: snapshot.exists ? snapshot.data() : null }));
    });
    return { ok: true };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.acceptFieldInvite = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { token } = request.data || {};
  if (!validToken(token)) throw new HttpsError('not-found', 'This invite link is not valid.');
  try {
    const found = await inviteByToken(token);
    const userSnapshot = await db.collection('users').doc(uid).get();
    const inviterAccount = found ? await findAccount(found.data().inviterRole, found.data().inviterId) : null;
    const inviterName = (inviterAccount && inviterAccount.name) || '';
    await db.runTransaction(async (transaction) => {
      const fresh = found ? await transaction.get(found.ref) : null;
      const invite = fresh && fresh.exists ? { ...fresh.data(), id: fresh.id } : null;
      let linkRef = null;
      let existingLink = null;
      if (invite) {
        linkRef = db.collection('fieldLinks').doc(`${safeIdPart(invite.inviterRole)}_${safeIdPart(invite.inviterId)}_${safeIdPart(actor.profileId)}`);
        const linkSnapshot = await transaction.get(linkRef);
        existingLink = linkSnapshot.exists ? linkSnapshot.data() : null;
      }
      const plan = fieldTeams.planAcceptInvite({
        actor,
        emailVerified: request.auth.token && request.auth.token.email_verified === true,
        invite,
        staffName: userSnapshot.exists ? userSnapshot.data().name : '',
        inviterName,
        existingLink,
        now: new Date().toISOString(),
      });
      transaction.update(found.ref, plan.inviteUpdate);
      if (plan.link) transaction.set(linkRef, plan.link);
    });
    const inviterData = found.data();
    await emitNotifications({
      category: 'team',
      title: 'A field worker joined your team',
      body: (userSnapshot.exists && userSnapshot.data().name) || 'Field worker',
      actor: { role: actor.role, id: actor.profileId },
      recipients: [{
        role: inviterData.inviterRole,
        id: inviterData.inviterId,
        view: inviterData.inviterRole === 'owner' ? 'owner-field-team' : 'agent-field-team',
      }],
    });
    return { ok: true, inviterName: inviterName || 'your host' };
  } catch (error) {
    throw failFrom(error);
  }
});

// The owner or agent removes a worker, or the worker leaves. Jobs that team gave the worker go back to unassigned.
exports.removeFieldLink = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { linkId } = request.data || {};
  if (typeof linkId !== 'string' || !linkId) throw new HttpsError('invalid-argument', 'Choose a team member to remove.');
  const linkRef = db.collection('fieldLinks').doc(linkId);
  try {
    const linkSnapshot = await linkRef.get();
    const link = linkSnapshot.exists ? { ...linkSnapshot.data(), id: linkSnapshot.id } : null;
    const { by } = fieldTeams.planRemoveLink({ actor, link });

    const owned = link.principalRole === 'owner'
      ? await db.collection('listings').where('ownerId', '==', link.principalId).get()
      : await db.collection('listings').where('agentId', '==', link.principalId).get();
    const homeIds = fieldTeams.homesFor(link, owned.docs.map((entry) => ({ ...entry.data(), id: entry.id })));
    const taskSnapshot = await db.collection('ownerTasks').where('assigneeId', '==', link.staffId).get();
    const reservations = [];
    for (let start = 0; start < homeIds.length; start += 10) {
      // eslint-disable-next-line no-await-in-loop
      const chunk = await db.collection('reservations').where('listingId', 'in', homeIds.slice(start, start + 10)).get();
      chunk.docs.forEach((entry) => reservations.push({ ...entry.data(), id: entry.id }));
    }
    const plan = fieldTeams.planRelease({
      staffId: link.staffId,
      homeIds,
      tasks: taskSnapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
      reservations,
    });

    const now = new Date().toISOString();
    const writes = [
      ...plan.taskUpdates.map(({ id, change }) => (batch) => batch.update(db.collection('ownerTasks').doc(id), { ...change, updatedAt: now })),
      ...plan.reservationUpdates.map(({ id, tasks }) => (batch) => batch.update(db.collection('reservations').doc(id), { tasks, updatedAt: now })),
      (batch) => batch.delete(linkRef),
    ];
    for (let start = 0; start < writes.length; start += 400) {
      const batch = db.batch();
      writes.slice(start, start + 400).forEach((write) => write(batch));
      // eslint-disable-next-line no-await-in-loop
      await batch.commit();
    }
    await emitNotifications({
      category: 'team',
      title: by === 'staff' ? 'A field worker left your team' : 'You were removed from a team',
      body: by === 'staff' ? (link.staffName || 'Field worker') : (link.principalName || 'Team'),
      actor: { role: actor.role, id: actor.profileId },
      recipients: [
        by === 'staff'
          ? {
            role: link.principalRole,
            id: link.principalId,
            view: link.principalRole === 'owner' ? 'owner-field-team' : 'agent-field-team',
          }
          : { role: 'field', id: link.staffId, view: 'field-settings' },
      ],
    });
    return { ok: true, by, released: plan.released };
  } catch (error) {
    throw failFrom(error);
  }
});

// Field workers cannot query listings or reservations directly; this returns only their teams' homes and job-relevant stay fields.
exports.getFieldWorkspace = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  if (actor.role !== 'field') {
    throw new HttpsError('permission-denied', 'Only field worker accounts can load the field workspace.');
  }
  try {
    const linksSnap = await db.collection('fieldLinks').where('staffId', '==', actor.profileId).get();
    const links = linksSnap.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    if (links.length === 0) return { listings: [], reservations: [] };

    const listingsByPrincipal = {};
    const principalKeys = [...new Set(links.map((link) => `${link.principalRole}:${link.principalId}`))];
    await Promise.all(principalKeys.map(async (key) => {
      const sep = key.indexOf(':');
      const principalRole = key.slice(0, sep);
      const principalId = key.slice(sep + 1);
      const field = principalRole === 'owner' ? 'ownerId' : 'agentId';
      const snap = await db.collection('listings').where(field, '==', principalId).get();
      listingsByPrincipal[key] = snap.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    }));

    const { listings } = fieldTeams.planFieldWorkspace({ links, listingsByPrincipal, reservations: [] });
    const homeIds = listings.map((listing) => listing.id);
    const reservations = [];
    for (let start = 0; start < homeIds.length; start += 10) {
      // eslint-disable-next-line no-await-in-loop
      const chunk = await db.collection('reservations').where('listingId', 'in', homeIds.slice(start, start + 10)).get();
      chunk.docs.forEach((entry) => reservations.push({ ...entry.data(), id: entry.id }));
    }
    return fieldTeams.planFieldWorkspace({ links, listingsByPrincipal, reservations });
  } catch (error) {
    throw failFrom(error);
  }
});

// ——— Day rules, maintenance blocks and the calendar guests see ———
// dayRules and maintenanceBlocks are read and written only through these functions. They carry private notes
// (why a night was blocked, who is working on the property), so guests get a stripped-down calendar instead.

const MANAGER_ROLES = ['agent', 'subagent', 'owner'];

async function manageableListing(actor, listingId) {
  if (typeof listingId !== 'string' || !listingId) throw new HttpsError('invalid-argument', 'Choose a property.');
  const snapshot = await db.collection('listings').doc(listingId).get();
  if (!snapshot.exists) throw new HttpsError('not-found', 'This property no longer exists.');
  const listing = { ...snapshot.data(), id: snapshot.id };
  if (!MANAGER_ROLES.includes(actor.role) || !canManageListing(actor, listing)) {
    throw new HttpsError('permission-denied', 'You can only change the calendar of a property you manage.');
  }
  return listing;
}

const idsOf = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string' && id) : []);
async function docsByIds(collection, ids) {
  const unique = [...new Set(ids)].slice(0, 300);
  if (unique.length === 0) return [];
  const snapshots = await db.getAll(...unique.map((id) => db.collection(collection).doc(id)));
  return snapshots.filter((entry) => entry.exists).map((entry) => ({ ...entry.data(), id: entry.id }));
}
const stayRanges = (snapshot) => snapshot.docs.map((entry) => entry.data())
  .filter((stay) => ['pending', 'confirmed'].includes(stay.status))
  .map((stay) => ({ in: stay.in, out: stay.out }));

exports.getListingCalendars = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { listingIds } = request.data || {};
  if (!Array.isArray(listingIds) || listingIds.length === 0 || listingIds.length > 20 || !listingIds.every((id) => typeof id === 'string' && id)) {
    throw new HttpsError('invalid-argument', 'Ask for between 1 and 20 properties at a time.');
  }
  const calendars = {};
  await Promise.all([...new Set(listingIds)].map(async (id) => {
    const listingSnapshot = await db.collection('listings').doc(id).get();
    if (!listingSnapshot.exists) return;
    const listing = listingSnapshot.data();
    const canManage = MANAGER_ROLES.includes(actor.role) && canManageListing(actor, listing);
    if (!canManage && listing.published === false) return;
    const [rules, blocks, stays] = await Promise.all([
      db.collection('dayRules').where('listing', '==', id).get(),
      db.collection('maintenanceBlocks').where('listing', '==', id).get(),
      db.collection('reservations').where('listingId', '==', id).get(),
    ]);
    calendars[id] = pricing.calendarFor({
      canManage,
      rules: rules.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
      maintenance: blocks.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
      stays: stayRanges(stays),
    });
  }));
  return { calendars };
});

exports.saveDayRules = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { listingId, set, remove } = request.data || {};
  try {
    const listing = await manageableListing(actor, listingId);
    const current = await db.collection('dayRules').where('listing', '==', listingId).get();
    const named = await docsByIds('dayRules', [...(Array.isArray(set) ? set.map((rule) => rule && rule.id) : []), ...idsOf(remove)].filter((id) => typeof id === 'string'));
    const existing = [...current.docs.map((entry) => ({ ...entry.data(), id: entry.id })), ...named];
    const plan = pricing.planSaveRules({
      listing, set, remove, existing, count: current.size,
    });
    const batch = db.batch();
    plan.upserts.forEach((rule) => batch.set(db.collection('dayRules').doc(rule.id), rule));
    plan.removals.forEach((id) => batch.delete(db.collection('dayRules').doc(id)));
    await batch.commit();
    if (plan.upserts.length > 0 || plan.removals.length > 0) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: listingId,
        listingId,
        ownerId: listing.ownerId || '',
        agentId: listing.agentId || '',
        action: 'day-rules-saved',
        details: `Saved ${plan.upserts.length} and removed ${plan.removals.length} calendar rule${plan.upserts.length + plan.removals.length === 1 ? '' : 's'}`,
      });
      const otherRecipient = actor.role === 'owner'
        ? (listing.agentId ? { role: 'agent', id: listing.agentId, view: 'calendar' } : null)
        : (listing.ownerId ? { role: 'owner', id: listing.ownerId, view: 'owner-calendar' } : null);
      if (otherRecipient) {
        await emitNotifications({
          category: 'calendar',
          title: `Calendar rules updated for ${listing.name || 'a listing'}`,
          body: `${plan.upserts.length} updated · ${plan.removals.length} removed`,
          dedupeKey: `rules:${listingId}`,
          actor: { role: actor.role, id: actor.profileId },
          recipients: [otherRecipient],
        });
      }
    }
    return { saved: plan.upserts.length, removed: plan.removals.length };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.saveMaintenanceBlocks = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { listingId, set, remove } = request.data || {};
  try {
    const listing = await manageableListing(actor, listingId);
    const [current, stays] = await Promise.all([
      db.collection('maintenanceBlocks').where('listing', '==', listingId).get(),
      db.collection('reservations').where('listingId', '==', listingId).get(),
    ]);
    const named = await docsByIds('maintenanceBlocks', [...(Array.isArray(set) ? set.map((block) => block && block.id) : []), ...idsOf(remove)].filter((id) => typeof id === 'string'));
    const existing = [...current.docs.map((entry) => ({ ...entry.data(), id: entry.id })), ...named];
    const plan = pricing.planSaveBlocks({
      actor,
      listing,
      set,
      remove,
      existing,
      count: current.size,
      stays: [...stayRanges(stays), ...current.docs.map((entry) => ({ in: entry.data().in, out: entry.data().out }))],
      now: new Date().toISOString(),
    });
    const batch = db.batch();
    plan.upserts.forEach((block) => batch.set(db.collection('maintenanceBlocks').doc(block.id), block));
    plan.removals.forEach((id) => batch.delete(db.collection('maintenanceBlocks').doc(id)));
    await batch.commit();
    if (plan.upserts.length > 0 || plan.removals.length > 0) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: listingId,
        listingId,
        ownerId: listing.ownerId || '',
        agentId: listing.agentId || '',
        action: 'maintenance-blocks-saved',
        details: `Saved ${plan.upserts.length} and removed ${plan.removals.length} maintenance block${plan.upserts.length + plan.removals.length === 1 ? '' : 's'}`,
      });
      const otherRecipient = actor.role === 'owner'
        ? (listing.agentId ? { role: 'agent', id: listing.agentId, view: 'calendar' } : null)
        : (listing.ownerId ? { role: 'owner', id: listing.ownerId, view: 'owner-calendar' } : null);
      if (otherRecipient) {
        await emitNotifications({
          category: 'calendar',
          title: `Maintenance dates updated for ${listing.name || 'a listing'}`,
          body: `${plan.upserts.length} saved · ${plan.removals.length} removed`,
          dedupeKey: `maintenance:${listingId}`,
          actor: { role: actor.role, id: actor.profileId },
          recipients: [otherRecipient],
        });
      }
    }
    return { saved: plan.upserts.length, removed: plan.removals.length };
  } catch (error) {
    throw failFrom(error);
  }
});

// ——— Partner agents ———
// Offers are read-only for clients; every change goes through these four functions so caps, ownership and
// lifecycle rules are enforced server-side.

exports.requestPartnership = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { listingId } = request.data || {};
  if (typeof listingId !== 'string' || !listingId) {
    throw new HttpsError('invalid-argument', 'Choose a property.');
  }
  try {
    const listingSnapshot = await db.collection('listings').doc(listingId).get();
    const listing = listingSnapshot.exists ? { ...listingSnapshot.data(), id: listingSnapshot.id } : null;
    const existing = await db.collection('partnerOffers')
      .where('agentId', '==', actor.profileId)
      .where('listingId', '==', listingId)
      .get();
    const offer = partners.planRequest({
      actor,
      listing,
      existingOffers: existing.docs.map((entry) => ({ ...entry.data(), id: entry.id })),
      now: new Date().toISOString(),
    });
    const ref = db.collection('partnerOffers').doc();
    await ref.set(offer);
    await writeAudit({
      actorRole: actor.role,
      actorId: actor.profileId,
      entityType: 'listing',
      entityId: listingId,
      listingId,
      ownerId: offer.ownerId || '',
      agentId: offer.agentId || '',
      action: 'partner-requested',
      details: 'Agent requested partnership to market listing',
    });
    await emitNotifications({
      category: 'team',
      title: 'New partner agent request',
      body: (listing && listing.name) || 'A property',
      actor: { role: actor.role, id: actor.profileId },
      recipients: [{ role: 'owner', id: offer.ownerId, view: 'owner-partners' }],
    });
    return { id: ref.id, ...offer };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.answerPartnership = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { offerId, approve, maxMarkup } = request.data || {};
  if (typeof offerId !== 'string' || !offerId) {
    throw new HttpsError('invalid-argument', 'Choose a partnership request.');
  }
  const ref = db.collection('partnerOffers').doc(offerId);
  try {
    let change;
    let resolvedOffer = null;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const offer = snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
      resolvedOffer = offer;
      change = partners.planAnswer({
        actor, offer, approve, maxMarkup, now: new Date().toISOString(),
      });
      transaction.update(ref, change);
    });
    if (resolvedOffer) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: resolvedOffer.listingId,
        listingId: resolvedOffer.listingId,
        ownerId: resolvedOffer.ownerId || '',
        agentId: resolvedOffer.agentId || '',
        action: approve ? 'partner-approved' : 'partner-declined',
        details: approve ? `Approved partner offer (max markup ${change.maxMarkup}%)` : 'Declined partner offer',
      });
      await emitNotifications({
        category: 'team',
        title: approve ? 'Partnership request approved' : 'Partnership request declined',
        body: approve ? `Up to ${change.maxMarkup}% markup allowed` : 'Your request was declined',
        actor: { role: actor.role, id: actor.profileId },
        recipients: [{ role: 'agent', id: resolvedOffer.agentId, view: 'partner-listings' }],
      });
    }
    return { id: offerId, ...change };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.setPartnerMarkup = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { offerId, percent } = request.data || {};
  if (typeof offerId !== 'string' || !offerId) {
    throw new HttpsError('invalid-argument', 'Choose a partnership.');
  }
  const ref = db.collection('partnerOffers').doc(offerId);
  try {
    let change;
    let resolvedOffer = null;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const offer = snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
      resolvedOffer = offer;
      change = partners.planMarkup({ actor, offer, percent });
      transaction.update(ref, change);
    });
    if (resolvedOffer) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: resolvedOffer.listingId,
        listingId: resolvedOffer.listingId,
        ownerId: resolvedOffer.ownerId || '',
        agentId: resolvedOffer.agentId || '',
        action: 'partner-markup-updated',
        details: `Partner markup set to ${change.markupPercent}%`,
      });
    }
    return { id: offerId, ...change };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.changePartnership = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { offerId, action } = request.data || {};
  if (typeof offerId !== 'string' || !offerId) {
    throw new HttpsError('invalid-argument', 'Choose a partnership.');
  }
  const ref = db.collection('partnerOffers').doc(offerId);
  try {
    let change;
    let resolvedOffer = null;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const offer = snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
      resolvedOffer = offer;
      change = partners.planChange({ actor, offer, action });
      transaction.update(ref, change);
    });
    if (resolvedOffer) {
      await writeAudit({
        actorRole: actor.role,
        actorId: actor.profileId,
        entityType: 'listing',
        entityId: resolvedOffer.listingId,
        listingId: resolvedOffer.listingId,
        ownerId: resolvedOffer.ownerId || '',
        agentId: resolvedOffer.agentId || '',
        action: `partner-${action}`,
        details: `Partnership ${change.status}`,
      });
      const notifyOwner = actor.role === 'agent';
      await emitNotifications({
        category: 'team',
        title: `Partnership ${change.status}`,
        body: notifyOwner ? 'Updated by partner agent' : 'Updated by owner',
        actor: { role: actor.role, id: actor.profileId },
        recipients: [
          notifyOwner
            ? { role: 'owner', id: resolvedOffer.ownerId, view: 'owner-partners' }
            : { role: 'agent', id: resolvedOffer.agentId, view: 'partner-listings' },
        ],
      });
    }
    return { id: offerId, ...change };
  } catch (error) {
    throw failFrom(error);
  }
});

// ——— Account deletion ———
// Removes the caller's own profile, public profile, settings and Auth account, closes open invites/offers/links,
// unpublishes their sole-owned listings so guests stop seeing them, and releases any field jobs assigned to them.
// Historical booking records are preserved for the other parties involved.
exports.deleteMyAccount = onCall(async (request) => {
  const uid = requireAuth(request);
  const userRef = db.collection('users').doc(uid);
  const userSnapshot = await userRef.get();
  const profile = userSnapshot.exists ? userSnapshot.data() : null;
  const role = profile ? profile.role : null;
  const profileId = role === 'client'
    ? profile.guestProfileId || uid
    : role === 'field'
      ? profile.fieldProfileId || uid
      : (profile && (profile.agentProfileId || profile.ownerProfileId)) || uid;
  const now = new Date().toISOString();

  const writes = [
    (batch) => batch.delete(userRef),
    (batch) => batch.delete(db.collection('publicProfiles').doc(uid)),
    (batch) => batch.delete(db.collection('userSettings').doc(uid)),
  ];

  if (role === 'owner' || role === 'agent' || role === 'subagent') {
    const normalizedRole = role === 'owner' ? 'owner' : 'agent';
    const [invitesSnap, linksSnap, offersSnap, agentLinksSnap, listingsSnap] = await Promise.all([
      db.collection('invites').where('inviterRole', '==', normalizedRole).where('inviterId', '==', profileId).get(),
      db.collection('fieldLinks').where('principalRole', '==', normalizedRole).where('principalId', '==', profileId).get(),
      db.collection('partnerOffers').where(normalizedRole === 'owner' ? 'ownerId' : 'agentId', '==', profileId).get(),
      db.collection('agentLinks').where(normalizedRole === 'owner' ? 'ownerId' : 'agentId', '==', profileId).get(),
      db.collection('listings').where(normalizedRole === 'owner' ? 'ownerId' : 'agentId', '==', profileId).get(),
    ]);
    invitesSnap.docs.forEach((docSnap) => {
      if (docSnap.data().status === 'pending') {
        writes.push((batch) => batch.update(docSnap.ref, { status: 'revoked' }));
      }
    });
    linksSnap.docs.forEach((docSnap) => writes.push((batch) => batch.delete(docSnap.ref)));
    offersSnap.docs.forEach((docSnap) => {
      if (['pending', 'active', 'paused'].includes(docSnap.data().status)) {
        writes.push((batch) => batch.update(docSnap.ref, { status: normalizedRole === 'owner' ? 'revoked' : 'ended' }));
      }
    });
    agentLinksSnap.docs.forEach((docSnap) => {
      if (['pending', 'active'].includes(docSnap.data().status)) {
        writes.push((batch) => batch.update(docSnap.ref, { status: 'ended', respondedAt: now }));
      }
    });
    listingsSnap.docs.forEach((docSnap) => {
      if (normalizedRole === 'owner') {
        writes.push((batch) => batch.update(docSnap.ref, { published: false, partnerOpen: false, updatedAt: now }));
      } else if (docSnap.data().ownerId) {
        writes.push((batch) => batch.update(docSnap.ref, { agentId: '', updatedAt: now }));
      } else {
        writes.push((batch) => batch.update(docSnap.ref, { published: false, partnerOpen: false, updatedAt: now }));
      }
    });
  } else if (role === 'field') {
    const [linksSnap, tasksSnap] = await Promise.all([
      db.collection('fieldLinks').where('staffId', '==', profileId).get(),
      db.collection('ownerTasks').where('assigneeUid', '==', uid).get(),
    ]);
    linksSnap.docs.forEach((docSnap) => writes.push((batch) => batch.delete(docSnap.ref)));
    tasksSnap.docs.forEach((docSnap) => {
      if (!docSnap.data().done) {
        writes.push((batch) => batch.update(docSnap.ref, {
          assigneeId: null, assigneeUid: null, assigneeName: '', updatedAt: now,
        }));
      }
    });
  }

  for (let start = 0; start < writes.length; start += 400) {
    const batch = db.batch();
    writes.slice(start, start + 400).forEach((write) => write(batch));
    // eslint-disable-next-line no-await-in-loop
    await batch.commit();
  }

  await getAuth().deleteUser(uid);
  return { deleted: true };
});

// ——— Stage 3: Reviews (server-verified) ———

exports.submitStayReview = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reservationId, rating, comment } = request.data || {};
  if (typeof reservationId !== 'string' || !reservationId) {
    throw new HttpsError('invalid-argument', 'Choose a stay to review.');
  }
  const resRef = db.collection('reservations').doc(reservationId);
  const reviewRef = db.collection('reviews').doc(`review-${reservationId}`);
  try {
    let planned;
    await db.runTransaction(async (transaction) => {
      const [resSnap, existingSnap] = await Promise.all([
        transaction.get(resRef),
        transaction.get(reviewRef),
      ]);
      const reservation = resSnap.exists ? { ...resSnap.data(), id: resSnap.id } : null;
      const listingSnap = reservation && reservation.listingId
        ? await transaction.get(db.collection('listings').doc(reservation.listingId))
        : null;
      const listing = listingSnap && listingSnap.exists ? { ...listingSnap.data(), id: listingSnap.id } : null;
      planned = records.planStayReview({
        actor,
        reservation,
        listing,
        existingReview: existingSnap.exists ? existingSnap.data() : null,
        rating,
        comment,
      });
      transaction.set(reviewRef, planned.data);
    });
    await writeAudit({
      actorRole: actor.role,
      actorId: actor.profileId,
      entityType: 'review',
      entityId: planned.id,
      listingId: planned.data.listing,
      ownerId: planned.data.ownerId,
      agentId: planned.data.agentId,
      action: 'guest-review-created',
      details: `Guest submitted a ${planned.data.rating}-star review for reservation ${reservationId}`,
    });
    await emitNotifications({
      category: 'reviews',
      title: `New ${planned.data.rating}-star stay review`,
      body: planned.data.comment.slice(0, 120),
      actor: { role: actor.role, id: actor.profileId },
      recipients: [
        planned.data.ownerId ? { role: 'owner', id: planned.data.ownerId, view: 'owner-listings' } : null,
        planned.data.agentId ? { role: 'agent', id: planned.data.agentId, view: 'listings' } : null,
      ].filter(Boolean),
    });
    return { id: planned.id, ...planned.data };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.submitReviewResponse = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reviewId, text } = request.data || {};
  if (typeof reviewId !== 'string' || !reviewId) {
    throw new HttpsError('invalid-argument', 'Choose a review to reply to.');
  }
  const reviewRef = db.collection('reviews').doc(reviewId);
  const responseRef = db.collection('reviewResponses').doc(`response-${reviewId}`);
  try {
    let planned;
    let guestId = '';
    await db.runTransaction(async (transaction) => {
      const [reviewSnap, existingSnap] = await Promise.all([
        transaction.get(reviewRef),
        transaction.get(responseRef),
      ]);
      const review = reviewSnap.exists ? { ...reviewSnap.data(), id: reviewSnap.id } : null;
      guestId = review ? review.guest : '';
      const listingSnap = review && review.listing
        ? await transaction.get(db.collection('listings').doc(review.listing))
        : null;
      const listing = listingSnap && listingSnap.exists ? { ...listingSnap.data(), id: listingSnap.id } : null;
      planned = records.planReviewResponse({
        actor,
        review,
        listing,
        existingResponse: existingSnap.exists ? existingSnap.data() : null,
        text,
      });
      transaction.set(responseRef, planned.data);
    });
    await writeAudit({
      actorRole: actor.role,
      actorId: actor.profileId,
      entityType: 'review',
      entityId: reviewId,
      listingId: planned.data.listingId,
      ownerId: planned.data.ownerId,
      agentId: planned.data.agentId,
      action: 'review-response-created',
      details: 'Replied to guest review',
    });
    if (guestId) {
      await emitNotifications({
        category: 'reviews',
        title: 'Your stay review got a reply',
        body: planned.data.text.slice(0, 120),
        actor: { role: actor.role, id: actor.profileId },
        recipients: [{ role: 'client', id: guestId, view: 'client-booking' }],
      });
    }
    return { id: planned.id, ...planned.data };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.saveAgentReview = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { agentId, rating, text = '' } = request.data || {};
  if (typeof agentId !== 'string' || !agentId) {
    throw new HttpsError('invalid-argument', 'Choose an agent to review.');
  }
  const reviewRef = db.collection('agentReviews').doc(`agent-review-${actor.profileId}-${agentId}`);
  try {
    const [linksSnap, listingsSnap, existingSnap] = await Promise.all([
      db.collection('agentLinks').where('ownerId', '==', actor.profileId).where('agentId', '==', agentId).limit(5).get(),
      db.collection('listings').where('ownerId', '==', actor.profileId).where('agentId', '==', agentId).limit(1).get(),
      reviewRef.get(),
    ]);
    const connected = !listingsSnap.empty || linksSnap.docs.some((docSnap) => docSnap.data().status === 'active');
    const planned = records.planAgentReview({
      actor,
      agentId,
      connected,
      rating,
      text,
      existingReview: existingSnap.exists ? { ...existingSnap.data(), id: existingSnap.id } : null,
    });
    await reviewRef.set(planned.data);
    await emitNotifications({
      category: 'reviews',
      title: planned.updated ? 'A review of you was updated' : 'New review from an owner',
      body: `${planned.data.rating} out of 5 stars`,
      actor: { role: actor.role, id: actor.profileId },
      recipients: [{ role: 'agent', id: agentId, view: 'agent-settings' }],
    });
    return { id: planned.id, updated: planned.updated, ...planned.data };
  } catch (error) {
    throw failFrom(error);
  }
});

exports.deleteAgentReview = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reviewId } = request.data || {};
  if (actor.role !== 'owner' || typeof reviewId !== 'string' || !reviewId) {
    throw new HttpsError('permission-denied', 'Only the owner who wrote this review can delete it.');
  }
  const ref = db.collection('agentReviews').doc(reviewId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== actor.profileId) {
    throw new HttpsError('permission-denied', 'You can only delete your own review.');
  }
  await ref.delete();
  return { ok: true };
});

exports.replyToAgentReview = onCall(async (request) => {
  const uid = requireAuth(request);
  const actor = await getActor(uid);
  const { reviewId, text } = request.data || {};
  if (typeof reviewId !== 'string' || !reviewId) {
    throw new HttpsError('invalid-argument', 'Choose a review to reply to.');
  }
  const ref = db.collection('agentReviews').doc(reviewId);
  try {
    let reply;
    let ownerId = '';
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const review = snap.exists ? { ...snap.data(), id: snap.id } : null;
      ownerId = review ? review.ownerId : '';
      const planned = records.planAgentReviewReply({ actor, review, text });
      reply = planned.reply;
      transaction.update(ref, { reply });
    });
    if (ownerId) {
      await emitNotifications({
        category: 'reviews',
        title: 'Your agent replied to your review',
        body: reply.text.slice(0, 120),
        actor: { role: actor.role, id: actor.profileId },
        recipients: [{ role: 'owner', id: ownerId, view: 'owner-agent-directory' }],
      });
    }
    return { id: reviewId, reply };
  } catch (error) {
    throw failFrom(error);
  }
});

// ——— Stage 3: Firestore Triggers (audit direct listing edits + direct-write notifications) ———

exports.onListingWrite = onDocumentWritten('listings/{listingId}', async (event) => {
  const { listingId } = event.params;
  const before = event.data && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after.exists ? event.data.after.data() : null;

  if (!before && after) {
    await writeAudit({
      actorRole: after.ownerId ? 'owner' : 'agent',
      actorId: after.ownerId || after.agentId || 'system',
      entityType: 'listing',
      entityId: listingId,
      listingId,
      ownerId: after.ownerId || '',
      agentId: after.agentId || '',
      action: 'listing-created',
      details: `Listing "${after.name || listingId}" created`,
    });
    return;
  }
  if (before && !after) {
    await writeAudit({
      actorRole: 'system',
      actorId: 'system',
      entityType: 'listing',
      entityId: listingId,
      listingId,
      ownerId: before.ownerId || '',
      agentId: before.agentId || '',
      action: 'listing-deleted',
      details: `Listing "${before.name || listingId}" deleted`,
    });
    return;
  }
  if (!before || !after) return;

  const changed = records.diffListingFields(before, after);
  if (!changed.length) return;

  await writeAudit({
    actorRole: 'system',
    actorId: 'system',
    entityType: 'listing',
    entityId: listingId,
    listingId,
    ownerId: after.ownerId || '',
    agentId: after.agentId || '',
    action: 'listing-updated',
    details: `Updated ${changed.join(', ')}`,
  });

  // Keep denormalized visibility/ownership metadata on reviews and reviewResponses in sync.
  const metaChanged = before.ownerId !== after.ownerId
    || before.agentId !== after.agentId
    || (before.published !== false) !== (after.published !== false);
  if (metaChanged) {
    const syncData = {
      ownerId: typeof after.ownerId === 'string' ? after.ownerId : '',
      agentId: typeof after.agentId === 'string' ? after.agentId : '',
      published: after.published !== false,
    };
    const [reviewsSnap, responsesSnap] = await Promise.all([
      db.collection('reviews').where('listing', '==', listingId).get(),
      db.collection('reviewResponses').where('listingId', '==', listingId).get(),
    ]);
    const updates = [...reviewsSnap.docs, ...responsesSnap.docs];
    for (let i = 0; i < updates.length; i += 400) {
      const batch = db.batch();
      updates.slice(i, i + 400).forEach((docSnap) => batch.update(docSnap.ref, syncData));
      // eslint-disable-next-line no-await-in-loop
      await batch.commit();
    }
  }

  if (after.agentId && after.ownerId) {
    await emitNotifications({
      category: 'calendar',
      title: `${after.name || 'A listing'} was updated`,
      body: `Changed: ${changed.slice(0, 4).join(', ')}`,
      dedupeKey: `listing-update:${listingId}`,
      recipients: [{ role: 'agent', id: after.agentId, view: 'agent-notices' }],
    });
  }
});

exports.onNoticeCreated = onDocumentCreated('notices/{noticeId}', async (event) => {
  const notice = event.data && event.data.data();
  if (!notice || !notice.agentId || notice.agentId === 'all') return;
  const toOwner = notice.fromRole === 'agent';
  await emitNotifications({
    category: 'messages',
    title: toOwner ? 'New notice from your agent' : 'New notice from owner',
    body: String(notice.text || '').slice(0, 120),
    actor: toOwner ? { role: 'agent', id: notice.agentId } : { role: 'owner', id: notice.ownerId },
    recipients: [
      toOwner
        ? { role: 'owner', id: notice.ownerId, view: 'owner-notices' }
        : { role: 'agent', id: notice.agentId, view: 'agent-notices' },
    ],
  });
});

exports.onNoticeUpdated = onDocumentUpdated('notices/{noticeId}', async (event) => {
  const before = event.data.before.data() || {};
  const after = event.data.after.data() || {};
  const prevReplies = Array.isArray(before.replies) ? before.replies : [];
  const nextReplies = Array.isArray(after.replies) ? after.replies : [];
  if (nextReplies.length <= prevReplies.length) return;
  const latest = nextReplies[nextReplies.length - 1];
  const fromAgent = latest && latest.fromRole === 'agent';
  await emitNotifications({
    category: 'messages',
    title: fromAgent ? 'Agent replied to a notice' : 'Owner replied to a notice',
    body: String((latest && latest.text) || '').slice(0, 120),
    actor: fromAgent ? { role: 'agent', id: after.agentId } : { role: 'owner', id: after.ownerId },
    recipients: [
      fromAgent
        ? { role: 'owner', id: after.ownerId, view: 'owner-notices' }
        : { role: 'agent', id: after.agentId, view: 'agent-notices' },
    ],
  });
});

exports.onHoldRequestWritten = onDocumentWritten('holdRequests/{holdId}', async (event) => {
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  if (!after) return;
  if (!before && after.status === 'pending') {
    await writeAudit({
      actorRole: 'agent',
      actorId: after.agentId,
      entityType: 'listing',
      entityId: after.listingId,
      listingId: after.listingId,
      ownerId: after.ownerId,
      agentId: after.agentId,
      action: 'hold-requested',
      details: `Hold requested for ${after.in} to ${after.out}`,
    });
    await emitNotifications({
      category: 'calendar',
      title: 'Hold requested',
      body: `${after.in} to ${after.out}`,
      actor: { role: 'agent', id: after.agentId },
      recipients: [{ role: 'owner', id: after.ownerId, view: 'owner-holds' }],
    });
    return;
  }
  if (before && before.status === 'pending' && after.status !== 'pending') {
    if (['approved', 'declined'].includes(after.status)) {
      await writeAudit({
        actorRole: 'owner',
        actorId: after.ownerId,
        entityType: 'listing',
        entityId: after.listingId,
        listingId: after.listingId,
        ownerId: after.ownerId,
        agentId: after.agentId,
        action: `hold-${after.status}`,
        details: `Owner ${after.status} hold for ${after.in} to ${after.out}`,
      });
      await emitNotifications({
        category: 'calendar',
        title: `Hold ${after.status}`,
        body: `${after.in} to ${after.out}`,
        actor: { role: 'owner', id: after.ownerId },
        recipients: [{ role: 'agent', id: after.agentId, view: 'agent-notices' }],
      });
    } else if (after.status === 'cancelled') {
      await writeAudit({
        actorRole: 'agent',
        actorId: after.agentId,
        entityType: 'listing',
        entityId: after.listingId,
        listingId: after.listingId,
        ownerId: after.ownerId,
        agentId: after.agentId,
        action: 'hold-cancelled',
        details: `Agent cancelled hold for ${after.in} to ${after.out}`,
      });
      await emitNotifications({
        category: 'calendar',
        title: 'Hold request cancelled',
        body: `${after.in} to ${after.out}`,
        actor: { role: 'agent', id: after.agentId },
        recipients: [{ role: 'owner', id: after.ownerId, view: 'owner-holds' }],
      });
    }
  }
});

exports.onConversationWritten = onDocumentWritten('conversations/{conversationId}', async (event) => {
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  if (!after) return;
  const prevLen = Array.isArray(before && before.messages) ? before.messages.length : 0;
  const messages = Array.isArray(after.messages) ? after.messages : [];
  if (messages.length <= prevLen) return;
  const latest = messages[messages.length - 1];
  if (!latest || !latest.sender) return;
  const fromGuest = latest.sender === 'guest';
  await emitNotifications({
    category: 'messages',
    title: fromGuest ? `New message from ${after.guestName || 'a guest'}` : `New message from ${after.agentName || 'your agent'}`,
    body: String(latest.text || '').slice(0, 120),
    dedupeKey: `msg:${event.params.conversationId}:${latest.sender}`,
    actor: fromGuest ? { role: 'client', id: after.guestId } : { role: 'agent', id: after.agentId },
    recipients: [
      fromGuest
        ? { role: 'agent', id: after.agentId, view: 'inbox' }
        : { role: 'client', id: after.guestId, view: 'client-messages' },
    ],
  });
});

exports.onOwnerOnsiteThreadWritten = onDocumentWritten('ownerOnsiteThreads/{threadId}', async (event) => {
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  if (!after) return;
  const prevLen = Array.isArray(before && before.messages) ? before.messages.length : 0;
  const messages = Array.isArray(after.messages) ? after.messages : [];
  if (messages.length <= prevLen) return;
  const latest = messages[messages.length - 1];
  if (!latest || !latest.senderRole) return;
  const fromOwner = latest.senderRole === 'owner';
  await emitNotifications({
    category: 'messages',
    title: fromOwner ? `Message from ${after.ownerName || 'owner'}` : `Reply from ${after.fieldName || 'on-site staff'}`,
    body: String(latest.text || '').slice(0, 120),
    dedupeKey: `onsite:${event.params.threadId}:${latest.senderRole}`,
    actor: fromOwner ? { role: 'owner', id: after.ownerId } : { role: 'field', id: after.fieldId },
    recipients: [
      fromOwner
        ? { role: 'field', id: after.fieldId, view: 'field-messages' }
        : { role: 'owner', id: after.ownerId, view: 'owner-messages' },
    ],
  });
});

// ——— OneSignal Web Push dispatcher ———
// Sends push notifications across all of a user's registered devices via OneSignal REST API
// whenever a new notification is created with deliver.push === true.
// Requires ONESIGNAL_REST_API_KEY (Firebase secret) and ONESIGNAL_APP_ID (function env var).
exports.onNotificationCreated = onDocumentCreated(
  {
    document: 'notifications/{notificationId}',
    secrets: [ONESIGNAL_REST_API_KEY],
  },
  async (event) => {
    const { notificationId } = event.params;
    const data = event.data && event.data.data();
    if (!data || !data.deliver || data.deliver.push !== true) return;
    if (!data.recipientRole || !data.recipientId) return;

    const appId = String(process.env.ONESIGNAL_APP_ID || '').trim();
    const apiKey = String(ONESIGNAL_REST_API_KEY.value() || '').trim();
    if (!appId || !apiKey) {
      console.warn('OneSignal push skipped: ONESIGNAL_APP_ID or ONESIGNAL_REST_API_KEY is not configured.');
      return;
    }

    const account = await findAccountDoc(data.recipientRole, data.recipientId);
    if (!account || !account.uid) return;

    const payload = records.buildOneSignalPayload(notificationId, data, {
      appId,
      externalUserId: account.uid,
      appUrl: process.env.APP_URL || '',
    });

    const response = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.error(`OneSignal delivery failed (${response.status}) for ${notificationId}:`, text.slice(0, 500));
    }
  },
);


