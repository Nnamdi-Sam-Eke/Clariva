const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');

initializeApp();
const db = getFirestore();

function requireAuth(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return request.auth.uid;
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
  } = request.data || {};

  if (!listingId || !validDateRange(checkIn, checkOut)
    || typeof guestRequest !== 'string' || guestRequest.length > 500
    || (guestName !== undefined && typeof guestName !== 'string')
    || !Number.isInteger(guestCount) || guestCount < 1 || guestCount > 20) {
    throw new HttpsError('invalid-argument', 'Provide a listing, valid dates, and a valid guest count.');
  }
  if (checkIn < new Date().toISOString().slice(0, 10)) {
    throw new HttpsError('invalid-argument', 'Check-in dates must be today or later.');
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
    const now = new Date().toISOString();
    created = {
      listingId,
      guestId: offlineBooking ? 'offline' : actor.profileId,
      guestUid: offlineBooking ? '' : uid,
      ...(offlineBooking ? { offlineGuestName: guestName.trim().slice(0, 100), offlineBooking: true } : {}),
      agentId: listing.agentId || '',
      ownerId: listing.ownerId || '',
      in: checkIn,
      out: checkOut,
      channel: offlineBooking ? 'Offline' : channel,
      status: offlineBooking ? 'confirmed' : 'pending',
      paid: 0,
      paidStatus: offlineBooking ? 'Offline' : 'Pending',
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
    if (!isClientOwner && !isHost) {
      throw new HttpsError('permission-denied', 'You cannot update this reservation.');
    }
    if (isClientOwner && changedFields.some((field) => field !== 'clientAction')) {
      throw new HttpsError('permission-denied', 'Clients may only request a change or cancellation.');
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

    const nextIn = updated.status === 'confirmed' || updated.status === 'pending'
      ? updated.in
      : '';
    const datesChanged = updated.in !== reservation.in || updated.out !== reservation.out;
    const activatesReservation = ['confirmed', 'pending'].includes(updated.status)
      && (reservation.status !== updated.status || datesChanged);
    if (activatesReservation && nextIn) {
      await assertNoOverlap(transaction, reservation.listingId, updated.in, updated.out, reservationId);
      transaction.update(listingRef, {
        bookingRevision: (Number(listing.bookingRevision) || 0) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.update(reservationRef, updated);
  });

  return { id: reservationId, reservation: updated };
});
