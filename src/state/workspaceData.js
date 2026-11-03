import { useCallback, useEffect, useRef, useState } from 'react';
import { LISTINGS, RESERVATIONS } from '../data';
import {
  createCloudReservation,
  decideCloudReservation,
  deleteListing,
  saveListing,
  updateCloudReservation,
  watchWorkspaceListings,
  watchWorkspaceReservations,
} from '../lib/firestoreApi';
import { isRecordArray, usePersistentState } from './persistence';

const LISTINGS_KEY = 'clariva.listings.v1';
const RESERVATIONS_KEY = 'clariva.reservations.v1';

function isListingArray(value) {
  return isRecordArray(value) && value.every((listing) => (
    typeof listing.id === 'string'
    && typeof listing.name === 'string'
    && typeof listing.type === 'string'
    && Number.isFinite(listing.rate)
    && typeof listing.agentId === 'string'
    && Array.isArray(listing.photos)
  ));
}

function isReservationArray(value) {
  return isRecordArray(value) && value.every((reservation) => (
    typeof reservation.id === 'string'
    && typeof reservation.guest === 'string'
    && typeof reservation.listing === 'string'
    && typeof reservation.in === 'string'
    && typeof reservation.out === 'string'
    && ['confirmed', 'pending', 'rejected', 'cancelled'].includes(reservation.status)
    && Number.isFinite(reservation.paid)
    && Array.isArray(reservation.tasks)
  ));
}

function resolveNext(current, update) {
  return typeof update === 'function' ? update(current) : update;
}

function sameRecord(first, second) {
  return JSON.stringify(first) === JSON.stringify(second);
}

export function useWorkspaceData({
  cloudEnabled,
  role,
  profileId,
  uid,
  onCloudError,
}) {
  const [demoListings, setDemoListings, listingsStorageError] = usePersistentState(
    LISTINGS_KEY,
    LISTINGS,
    isListingArray,
  );
  const [demoReservations, setDemoReservations, reservationsStorageError] = usePersistentState(
    RESERVATIONS_KEY,
    RESERVATIONS,
    isReservationArray,
  );
  const [cloudListings, setCloudListings] = useState(null);
  const [cloudReservations, setCloudReservations] = useState(null);
  const listings = cloudEnabled ? cloudListings || [] : demoListings;
  const reservations = cloudEnabled ? cloudReservations || [] : demoReservations;
  const listingsRef = useRef(listings);
  const reservationsRef = useRef(reservations);
  const [cloudSyncError, setCloudSyncError] = useState('');
  const [cloudReady, setCloudReady] = useState(false);

  useEffect(() => {
    listingsRef.current = listings;
  }, [listings]);
  useEffect(() => {
    reservationsRef.current = reservations;
  }, [reservations]);

  useEffect(() => {
    if (!cloudEnabled || !uid || !profileId || !role) {
      setCloudListings(null);
      setCloudReservations(null);
      setCloudReady(false);
      setCloudSyncError('');
      return undefined;
    }

    setCloudListings(null);
    setCloudReservations(null);
    setCloudReady(false);
    let listingsLoaded = false;
    let reservationsLoaded = false;
    const handleError = (error) => {
      console.error('Workspace data sync failed', error);
      setCloudSyncError(error.message || 'Workspace data could not be synchronized.');
      setCloudReady(true);
      onCloudError?.(error);
    };
    const maybeReady = () => {
      if (listingsLoaded && reservationsLoaded) {
        setCloudReady(true);
        setCloudSyncError('');
      }
    };
    const stopListings = watchWorkspaceListings({
      role,
      profileId,
      onChange: (records) => {
        listingsLoaded = true;
        listingsRef.current = records;
        setCloudListings(records);
        maybeReady();
      },
      onError: handleError,
    });
    const stopReservations = watchWorkspaceReservations({
      role,
      profileId,
      onChange: (records) => {
        reservationsLoaded = true;
        reservationsRef.current = records;
        setCloudReservations(records);
        maybeReady();
      },
      onError: handleError,
    });

    return () => {
      stopListings();
      stopReservations();
    };
  }, [cloudEnabled, onCloudError, profileId, role, uid]);

  const setListings = useCallback((update) => {
    if (!cloudEnabled) {
      setDemoListings(update);
      return;
    }
    if (!cloudReady) {
      onCloudError?.(new Error('Wait for workspace data to finish loading before changing listings.'));
      return;
    }

    const previous = listingsRef.current;
    const next = resolveNext(previous, update);
    if (!Array.isArray(next)) throw new Error('Listings must be an array.');
    listingsRef.current = next;
    setCloudListings(next);

    const previousById = new Map(previous.map((listing) => [listing.id, listing]));
    const nextById = new Map(next.map((listing) => [listing.id, listing]));
    const saveRecords = next.filter((listing) => !previousById.has(listing.id)
      || !sameRecord(previousById.get(listing.id), listing))
      .map((listing) => ({ id: listing.id, next: listing, promise: saveListing(listing) }));
    const deleteRecords = previous
      .filter((listing) => !nextById.has(listing.id))
      .map((listing) => ({ id: listing.id, promise: deleteListing(listing.id) }));
    Promise.allSettled([...saveRecords, ...deleteRecords].map((record) => record.promise)).then((results) => {
      const failures = results.map((result, index) => ({ result, record: [...saveRecords, ...deleteRecords][index] }))
        .filter(({ result }) => result.status === 'rejected');
      if (failures.length) {
        const restored = [...listingsRef.current];
        failures.forEach(({ record }) => {
          const currentIndex = restored.findIndex((listing) => listing.id === record.id);
          const previousListing = previousById.get(record.id);
          if (record.next) {
            if (currentIndex < 0 || !sameRecord(restored[currentIndex], record.next)) return;
            if (previousListing) restored[currentIndex] = previousListing;
            else restored.splice(currentIndex, 1);
            return;
          }
          if (currentIndex < 0 && previousListing) {
            const previousIndex = previous.findIndex((listing) => listing.id === record.id);
            const missingBefore = previous.slice(0, previousIndex)
              .filter((listing) => !restored.some((current) => current.id === listing.id)).length;
            restored.splice(Math.min(previousIndex - missingBefore, restored.length), 0, previousListing);
          }
        });
        listingsRef.current = restored;
        setCloudListings(restored);
        const error = failures[0].result.reason;
        console.error('Listing sync failed', error);
        setCloudSyncError(error.message || 'Listing changes could not be saved to Firestore.');
        onCloudError?.(error);
        return;
      }
      setCloudSyncError('');
    });
  }, [cloudEnabled, cloudReady, onCloudError, setDemoListings]);

  const setReservations = useCallback((update) => {
    if (!cloudEnabled) {
      setDemoReservations(update);
      return;
    }
    if (!cloudReady) {
      onCloudError?.(new Error('Wait for workspace data to finish loading before changing reservations.'));
      return;
    }

    const previous = reservationsRef.current;
    const next = resolveNext(previous, update);
    if (!Array.isArray(next)) throw new Error('Reservations must be an array.');
    reservationsRef.current = next;
    setCloudReservations(next);
    const previousById = new Map(previous.map((reservation) => [reservation.id, reservation]));
    const writes = next
      .filter((reservation) => previousById.has(reservation.id)
        && !sameRecord(previousById.get(reservation.id), reservation))
      .map((reservation) => ({
        id: reservation.id,
        previous: previousById.get(reservation.id),
        next: reservation,
        promise: updateCloudReservation(reservation, previousById.get(reservation.id)),
      }));
    Promise.allSettled(writes.map((write) => write.promise)).then((results) => {
      const failures = results.map((result, index) => ({ result, write: writes[index] }))
        .filter(({ result }) => result.status === 'rejected');
      if (failures.length) {
        const failed = new Map(failures.map(({ write }) => [write.id, write]));
        const restored = reservationsRef.current.map((reservation) => {
          const failedUpdate = failed.get(reservation.id);
          return failedUpdate && sameRecord(reservation, failedUpdate.next)
            ? failedUpdate.previous
            : reservation;
        });
        reservationsRef.current = restored;
        setCloudReservations(restored);
        const error = failures[0].result.reason;
        console.error('Reservation sync failed', error);
        setCloudSyncError(error.message || 'Reservation changes could not be saved.');
        onCloudError?.(error);
        return;
      }
      setCloudSyncError('');
    });
  }, [cloudEnabled, cloudReady, onCloudError, setDemoReservations]);

  const createReservation = useCallback(async (reservation) => {
    if (cloudEnabled) {
      if (!cloudReady) throw new Error('Workspace data is still loading. Try again shortly.');
      const created = await createCloudReservation(reservation);
      reservationsRef.current = [...reservationsRef.current, created];
      setCloudReservations(reservationsRef.current);
      return created;
    }

    const existingIds = reservationsRef.current
      .map((item) => Number(item.id.replace(/\D/g, '')))
      .filter(Number.isFinite);
    const id = `RES-${Math.max(10491, ...existingIds) + 1}`;
    const now = new Date().toISOString();
    const created = { ...reservation, id, createdAt: now, updatedAt: now };
    setReservations((previous) => [...previous, created]);
    return created;
  }, [cloudEnabled, cloudReady, setReservations]);

  const decideReservation = useCallback(async (reservationId, decision) => {
    if (!['confirmed', 'rejected'].includes(decision)) {
      throw new Error('Choose whether to accept or reject this booking request.');
    }
    const reservation = reservationsRef.current.find((item) => item.id === reservationId);
    if (!reservation || reservation.status !== 'pending') {
      throw new Error('This request has already been handled.');
    }
    if (cloudEnabled) {
      const updated = await decideCloudReservation(reservationId, decision);
      reservationsRef.current = reservationsRef.current.map((item) => (
        item.id === reservationId ? updated : item
      ));
      setCloudReservations(reservationsRef.current);
      return updated;
    }

    const updated = { ...reservation, status: decision, updatedAt: new Date().toISOString() };
    setReservations((previous) => previous.map((item) => (
      item.id === reservationId ? updated : item
    )));
    return updated;
  }, [cloudEnabled, setReservations]);

  return {
    listings,
    setListings,
    listingsStorageError,
    reservations,
    setReservations,
    createReservation,
    decideReservation,
    reservationsStorageError,
    cloudReady: !cloudEnabled || cloudReady,
    cloudSyncError,
  };
}
