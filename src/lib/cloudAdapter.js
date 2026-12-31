import {
  collection as collectionRef, doc, onSnapshot, query, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';

const BATCH_LIMIT = 450; // Firestore allows 500 writes per batch.

/** The Firestore implementation of the adapter used by state/cloudStore.js. */
export function createFirestoreAdapter(firestore = db) {
  return {
    subscribe(name, constraints, onDocs, onError) {
      if (!constraints || constraints.length === 0) {
        // Unscoped reads are never allowed: the security rules only permit queries limited to what you may see.
        queueMicrotask(() => onError && onError(new Error(`Refusing an unscoped read of ${name}.`)));
        return () => {};
      }
      const scoped = query(collectionRef(firestore, name), ...constraints.map(([field, op, value]) => where(field, op, value)));
      return onSnapshot(
        scoped,
        (snapshot) => onDocs(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }))),
        onError,
      );
    },

    subscribeDoc(name, id, onData, onError) {
      if (!id) {
        queueMicrotask(() => onData && onData(null));
        return () => {};
      }
      return onSnapshot(
        doc(firestore, name, id),
        (snapshot) => onData(snapshot.exists() ? snapshot.data() : null),
        onError,
      );
    },

    async mergeDoc(name, id, data) {
      await setDoc(doc(firestore, name, id), data, { merge: true });
    },

    async commit(name, { set = [], remove = [] }) {
      const operations = [
        ...set.map(({ id, data }) => ({ type: 'set', id, data })),
        ...remove.map((id) => ({ type: 'delete', id })),
      ];
      for (let start = 0; start < operations.length; start += BATCH_LIMIT) {
        const batch = writeBatch(firestore);
        operations.slice(start, start + BATCH_LIMIT).forEach((operation) => {
          const ref = doc(firestore, name, operation.id);
          if (operation.type === 'set') batch.set(ref, operation.data);
          else batch.delete(ref);
        });
        // eslint-disable-next-line no-await-in-loop
        await batch.commit();
      }
    },
  };
}
