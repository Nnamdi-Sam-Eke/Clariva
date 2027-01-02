/**
 * The calendar for every property a person can see, kept in step with the server.
 *
 * Signed in, day rules and maintenance blocks are not read from Firestore directly: they hold private notes and
 * the booking functions judge every stay against them. The server hands the people who run a property everything,
 * and anyone else only prices, blocked nights and the dates already taken (never who or why). This hook loads those
 * calendars, and turns `setDayRules(previous => ...)` style changes into server saves, so the screens that
 * edit rules do not need to know.
 *
 *   const { dayRules, maintenanceBlocks, reserved, setDayRules, setMaintenanceBlocks, ready, error } =
 *     useServerCalendars({ enabled, api, listingIds });
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { diffRecords } from './cloudStore';

const READ_CHUNK = 20; // the server answers up to 20 properties per call
const WRITE_CHUNK = 50; // and takes up to 50 changes per save (100 for rules)

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));
const flatten = (calendars, field) => Object.values(calendars).flatMap((calendar) => calendar[field] || []);

/** Dates others have taken, shaped like a stay so the booking calendar treats them as unavailable. */
export function reservedAsStays(calendars) {
  return Object.entries(calendars).filter(([, calendar]) => !calendar.manage).flatMap(([listingId, calendar]) => (
    (calendar.reserved || []).map((range, index) => ({
      id: `RESERVED-${listingId}-${index}`,
      listing: listingId,
      in: range.in,
      out: range.out,
      guest: '',
      channel: 'Reserved',
      status: 'confirmed',
      paid: 0,
      tasks: [],
      reservedRange: true,
    }))
  ));
}

const isMissingFunctionError = (error) => {
  const code = String(error?.code || '').toLowerCase();
  return code === 'functions/not-found'
    || code === 'functions/unimplemented'
    || code === 'functions/internal'
    || code === 'internal'
    || code === 'not-found'
    || code === 'unimplemented';
};

export function useServerCalendars({ enabled, api, listingIds = [] }) {
  const [calendars, setCalendars] = useState({});
  const [ready, setReady] = useState(!enabled);
  const [error, setError] = useState('');
  const latest = useRef({});
  const apiRef = useRef(api);
  apiRef.current = api;
  const idsKey = JSON.stringify([...new Set(listingIds)].sort());
  const idsRef = useRef([]);
  idsRef.current = JSON.parse(idsKey);

  const store = useCallback((next) => {
    latest.current = next;
    setCalendars(next);
  }, []);

  const load = useCallback(async (ids, { replace = false } = {}) => {
    const fetched = {};
    const groups = await Promise.all(chunk(ids, READ_CHUNK).map((group) => apiRef.current.getListingCalendars(group)));
    groups.forEach((result) => Object.assign(fetched, result));
    const kept = replace ? {} : Object.fromEntries(Object.entries(latest.current).filter(([id]) => !ids.includes(id)));
    store({ ...kept, ...fetched });
  }, [store]);

  useEffect(() => {
    if (!enabled) {
      store({});
      setReady(true);
      setError('');
      return undefined;
    }
    let active = true;
    setReady(false);
    const ids = idsRef.current;
    const start = ids.length ? load(ids, { replace: true }) : Promise.resolve(store({}));
    start.then(() => { if (active) { setError(''); setReady(true); } }).catch((failure) => {
      if (!active) return;
      if (isMissingFunctionError(failure)) {
        // Cloud Functions are unavailable on the Firebase free Spark plan; keep live Firestore reservations working.
        console.warn('Server calendar overrides unavailable; using workspace reservations only.', failure?.code || failure?.message);
        store({});
        setError('');
        setReady(true);
        return;
      }
      console.error('Calendars could not be loaded', failure);
      setError('Calendars could not be loaded. Check your connection and try again.');
      setReady(true);
    });
    return () => { active = false; };
  }, [enabled, idsKey, load, store]);

  // Other people change calendars too, so look again whenever the page comes back into view.
  useEffect(() => {
    if (!enabled) return undefined;
    const refresh = () => { if (idsRef.current.length) load(idsRef.current, { replace: true }).catch(() => {}); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [enabled, load]);

  const commit = useCallback((field, save, update) => {
    if (!enabled) return;
    const before = latest.current;
    const current = flatten(before, field);
    const next = typeof update === 'function' ? update(current) : update;
    const { set, remove } = diffRecords(current, next);
    if (set.length === 0 && remove.length === 0) return;

    const listingOf = new Map(current.map((record) => [record.id, record.listing]));
    const grouped = {};
    const group = (listingId) => { grouped[listingId] = grouped[listingId] || { set: [], remove: [] }; return grouped[listingId]; };
    set.forEach((record) => group(record.listing).set.push(record));
    remove.forEach((id) => { if (listingOf.get(id)) group(listingOf.get(id)).remove.push(id); });

    // Show the change at once, then confirm it with the server.
    const optimistic = { ...before };
    Object.keys(grouped).forEach((listingId) => {
      if (!optimistic[listingId]) return;
      optimistic[listingId] = { ...optimistic[listingId], [field]: next.filter((record) => record.listing === listingId) };
    });
    store(optimistic);

    Promise.all(Object.entries(grouped).map(async ([listingId, change]) => {
      const sets = chunk(change.set, WRITE_CHUNK);
      const removals = chunk(change.remove, WRITE_CHUNK);
      for (let index = 0; index < Math.max(sets.length, removals.length); index += 1) {
        // eslint-disable-next-line no-await-in-loop
        await save({ listingId, set: sets[index] || [], remove: removals[index] || [] });
      }
    }))
      .then(() => { setError(''); return load(Object.keys(grouped)); })
      .catch((failure) => {
        console.error('Calendar change could not be saved', failure);
        store(before);
        setError(failure.message || 'Your change could not be saved. Try again.');
        load(Object.keys(grouped)).catch(() => {});
      });
  }, [enabled, load, store]);

  const setDayRules = useCallback((update) => commit('rules', (payload) => apiRef.current.saveDayRules(payload), update), [commit]);
  const setMaintenanceBlocks = useCallback((update) => commit('maintenance', (payload) => apiRef.current.saveMaintenanceBlocks(payload), update), [commit]);

  return {
    dayRules: flatten(calendars, 'rules'),
    maintenanceBlocks: flatten(calendars, 'maintenance'),
    reserved: reservedAsStays(calendars),
    setDayRules,
    setMaintenanceBlocks,
    ready,
    error,
    refresh: () => load(idsRef.current, { replace: true }),
  };
}
