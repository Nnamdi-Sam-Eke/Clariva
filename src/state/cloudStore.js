/**
 * Synced stores: the same `[value, setValue, error]` shape as usePersistentState, but backed by
 * Firestore when someone is signed in. Screens keep calling `setThings((previous) => [...previous, x])`;
 * the hook works out which records were added, changed or removed and writes just those.
 *
 * Why this shape: most of Clariva's device-only data is a list of records with an `id` (links, holds,
 * offers, notices, reviews, ...). One generic hook moves all of them without rewriting each screen.
 *
 * Rules the hook enforces:
 *  - Every read must be scoped (at least one `where` constraint). A whole-collection read is refused,
 *    which keeps the app compatible with security rules that only allow scoped queries.
 *  - Signed-in data never touches localStorage, so one account's data cannot leak into another's.
 *  - Writes are optimistic. If one fails, the list goes back to what it was and an error is returned.
 *
 * An adapter provides the storage: createFirestoreAdapter (lib/cloudAdapter.js) in the app,
 * createMemoryAdapter (state/memoryAdapter.js) in tests.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePersistentState } from './persistence';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (isObject(value)) return Object.keys(value).sort().reduce((out, key) => ({ ...out, [key]: sortKeys(value[key]) }), {});
  return value;
}

/** Firestore refuses `undefined`, so drop it (deeply) before writing. */
export function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (isObject(value)) {
    return Object.keys(value).reduce((out, key) => (value[key] === undefined ? out : { ...out, [key]: stripUndefined(value[key]) }), {});
  }
  return value;
}

export const sameRecord = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));

/** What changed between two lists of records: { set: records to write, remove: ids to delete }. */
export function diffRecords(previous = [], next = []) {
  const before = new Map(previous.map((record) => [record.id, record]));
  const after = new Map(next.map((record) => [record.id, record]));
  const set = next.filter((record) => !before.has(record.id) || !sameRecord(before.get(record.id), record));
  const remove = previous.filter((record) => !after.has(record.id)).map((record) => record.id);
  return { set, remove };
}

const byCreation = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id));

const defaultToDoc = ({ id, ...rest }) => rest;
const defaultFromDoc = (id, data) => ({ id, ...data });

const IDLE = {
  records: [], ready: true, error: '',
};

/**
 * The cloud half. `scopes` is a list of queries whose results are merged (for example "links where
 * ownerId is me" and "links where agentId is me"); each is an array of [field, op, value].
 */
export function useRemoteCollection({
  enabled, adapter, collection, scopes = [], validate = () => true, toDoc = defaultToDoc, fromDoc = defaultFromDoc,
}) {
  const [state, setState] = useState(enabled ? { records: [], ready: false, error: '' } : IDLE);
  const recordsRef = useRef(state.records);
  const scopeKey = JSON.stringify(scopes);
  const active = Boolean(enabled && adapter && collection);
  const validateRef = useRef(validate);
  const fromDocRef = useRef(fromDoc);
  validateRef.current = validate;
  fromDocRef.current = fromDoc;

  useEffect(() => {
    if (!active) {
      recordsRef.current = [];
      setState(IDLE);
      return undefined;
    }
    const wanted = JSON.parse(scopeKey);
    if (wanted.length === 0) {
      recordsRef.current = [];
      setState({ records: [], ready: true, error: '' });
      return undefined;
    }
    setState({ records: [], ready: false, error: '' });
    recordsRef.current = [];

    const results = new Map();
    const unsubscribers = [];
    let cancelled = false;

    const publish = () => {
      const merged = new Map();
      results.forEach((docs) => docs.forEach(({ id, data }) => merged.set(id, fromDocRef.current(id, data))));
      const all = [...merged.values()].sort(byCreation);
      const valid = all.filter((record) => validateRef.current([record]));
      recordsRef.current = valid;
      setState({
        records: valid,
        ready: results.size === wanted.length,
        error: valid.length < all.length ? 'Some saved records could not be read and were skipped.' : '',
      });
    };

    wanted.forEach((constraints, index) => {
      unsubscribers.push(adapter.subscribe(collection, constraints, (docs) => {
        if (cancelled) return;
        results.set(index, docs);
        publish();
      }, (error) => {
        if (cancelled) return;
        console.error(`Unable to read ${collection}.`, error);
        results.set(index, results.get(index) || []);
        const isPermission = error?.code === 'permission-denied' || /insufficient permissions/i.test(String(error?.message || ''));
        const message = isPermission
          ? 'Some workspace data could not be loaded because your account does not have permission for those records.'
          : 'Some data could not be loaded. Check your connection and try again.';
        setState((current) => ({ ...current, ready: true, error: message }));
      }));
    });

    return () => {
      cancelled = true;
      unsubscribers.forEach((unsubscribe) => unsubscribe && unsubscribe());
    };
  }, [active, adapter, collection, scopeKey]);

  const setRecords = useCallback((update) => {
    if (!active) return;
    const previous = recordsRef.current;
    const next = typeof update === 'function' ? update(previous) : update;
    const { set, remove } = diffRecords(previous, next);
    if (set.length === 0 && remove.length === 0) return;
    recordsRef.current = next;
    setState((current) => ({ ...current, records: next, error: '' }));
    Promise.resolve(adapter.commit(collection, {
      set: set.map((record) => ({ id: record.id, data: stripUndefined(toDoc(record)) })),
      remove,
    })).catch((error) => {
      console.error(`Unable to save ${collection}.`, error);
      recordsRef.current = previous;
      const isPermission = error?.code === 'permission-denied' || /insufficient permissions/i.test(String(error?.message || ''));
      const message = isPermission
        ? 'Your change could not be saved because your account lacks permission for this record.'
        : 'Your change could not be saved. Check your connection and try again.';
      setState((current) => ({ ...current, records: previous, error: message }));
    });
  }, [active, adapter, collection, toDoc]);

  return [state.records, setRecords, state.error, state.ready];
}

/**
 * One call for a screen's store. Signed out or in the offline demo (`cloud.enabled` false) it is exactly
 * usePersistentState. Signed in, it is the Firestore-backed list described by `cloud`.
 *
 *   const [links, setLinks, error, ready] = useSyncedCollection('clariva.agent-links.v1', [], isLinkArray, {
 *     enabled: cloudWorkspaceEnabled, adapter, collection: 'agentLinks',
 *     scopes: [[['ownerId', '==', ownerId]], [['agentId', '==', agentId]]],
 *   });
 */
export function useSyncedCollection(key, initialValue, validate, cloud = {}) {
  const local = usePersistentState(key, initialValue, validate);
  const remote = useRemoteCollection({ ...cloud, validate });
  return cloud.enabled ? remote : [local[0], local[1], local[2], true];
}

/**
 * Syncs a single field inside `userSettings/{uid}` when signed in, and falls back to plain localStorage
 * in the offline demo. Keeps per-user maps (`agentSettings`, `notifPrefsMap`, `guideMap`) out of
 * browser storage when authenticated.
 */
export function useSyncedUserSetting(localKey, initialValue, validate, {
  enabled, adapter, uid, field,
} = {}) {
  const local = usePersistentState(localKey, initialValue, validate);
  const [remoteState, setRemoteState] = useState({ value: initialValue, error: '', ready: !enabled });
  const valueRef = useRef(initialValue);
  const active = Boolean(enabled && adapter && uid && field);
  const validateRef = useRef(validate);
  const initialRef = useRef(initialValue);
  validateRef.current = validate;
  initialRef.current = initialValue;

  useEffect(() => {
    if (!active) {
      valueRef.current = initialRef.current;
      setRemoteState({ value: initialRef.current, error: '', ready: true });
      return undefined;
    }
    setRemoteState({ value: initialRef.current, error: '', ready: false });
    const unsub = adapter.subscribeDoc
      ? adapter.subscribeDoc('userSettings', uid, (data) => {
        const next = data && data[field] !== undefined && validateRef.current(data[field])
          ? data[field]
          : initialRef.current;
        valueRef.current = next;
        setRemoteState({ value: next, error: '', ready: true });
      }, (error) => {
        console.error(`Unable to read userSettings.${field}.`, error);
        setRemoteState((current) => ({ ...current, ready: true, error: 'Your settings could not be loaded.' }));
      })
      : adapter.subscribe('userSettings', [['uid', '==', uid]], (docs) => {
        const doc = docs.find((entry) => entry.id === uid) || docs[0];
        const next = doc?.data && doc.data[field] !== undefined && validateRef.current(doc.data[field])
          ? doc.data[field]
          : initialRef.current;
        valueRef.current = next;
        setRemoteState({ value: next, error: '', ready: true });
      }, (error) => {
        console.error(`Unable to read userSettings.${field}.`, error);
        setRemoteState((current) => ({ ...current, ready: true, error: 'Your settings could not be loaded.' }));
      });
    return () => unsub && unsub();
  }, [active, adapter, field, uid]);

  const setRemoteValue = useCallback((update) => {
    if (!active) return;
    const previous = valueRef.current;
    const next = typeof update === 'function' ? update(previous) : update;
    if (sameRecord(previous, next)) return;
    valueRef.current = next;
    setRemoteState((current) => ({ ...current, value: next, error: '' }));
    const write = adapter.mergeDoc
      ? adapter.mergeDoc('userSettings', uid, stripUndefined({ uid, [field]: next, updatedAt: new Date().toISOString() }))
      : adapter.commit('userSettings', { set: [{ id: uid, data: stripUndefined({ uid, [field]: next, updatedAt: new Date().toISOString() }) }] });
    Promise.resolve(write).catch((error) => {
      console.error(`Unable to save userSettings.${field}.`, error);
      valueRef.current = previous;
      setRemoteState((current) => ({ ...current, value: previous, error: 'Your settings could not be saved.' }));
    });
  }, [active, adapter, field, uid]);

  return active ? [remoteState.value, setRemoteValue, remoteState.error, remoteState.ready] : [local[0], local[1], local[2], true];
}

