/**
 * An in-memory stand-in for Firestore with the same adapter interface. It lets tests (and the design
 * doc's examples) put several "users" on one shared store, which is how two-person features are checked
 * without a Firebase emulator. Queries support ==, !=, in and array-contains on top-level fields.
 */
const test = (data, [field, op, value]) => {
  const actual = data[field];
  switch (op) {
    case '==': return actual === value;
    case '!=': return actual !== value;
    case 'in': return Array.isArray(value) && value.includes(actual);
    case 'array-contains': return Array.isArray(actual) && actual.includes(value);
    default: throw new Error(`Unsupported query operator: ${op}`);
  }
};

export function createMemoryAdapter() {
  const collections = new Map();
  const listeners = new Set();
  const failures = [];
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const snapshot = ({ name, constraints }) => [...table(name).entries()]
    .filter(([, data]) => constraints.every((constraint) => test(data, constraint)))
    .map(([id, data]) => ({ id, data: JSON.parse(JSON.stringify(data)) }));
  const notify = () => listeners.forEach((listener) => queueMicrotask(() => {
    if (listeners.has(listener)) listener.onDocs(snapshot(listener));
  }));

  return {
    subscribe(name, constraints, onDocs, onError) {
      if (!constraints || constraints.length === 0) {
        const error = new Error(`Refusing an unscoped read of ${name}.`);
        queueMicrotask(() => onError && onError(error));
        return () => {};
      }
      const listener = {
        name, constraints, onDocs, onError,
      };
      listeners.add(listener);
      queueMicrotask(() => { if (listeners.has(listener)) onDocs(snapshot(listener)); });
      return () => listeners.delete(listener);
    },
    subscribeDoc(name, id, onData) {
      const listener = {
        name, id, onData, isDoc: true,
      };
      listeners.add(listener);
      const readDoc = () => {
        const found = table(name).get(id);
        return found ? JSON.parse(JSON.stringify(found)) : null;
      };
      queueMicrotask(() => { if (listeners.has(listener)) onData(readDoc()); });
      return () => listeners.delete(listener);
    },
    async mergeDoc(name, id, data) {
      if (failures.length) throw failures.shift();
      const rows = table(name);
      const prev = rows.get(id) || {};
      rows.set(id, { ...prev, ...JSON.parse(JSON.stringify(data)) });
      listeners.forEach((listener) => queueMicrotask(() => {
        if (!listeners.has(listener)) return;
        if (listener.isDoc) {
          if (listener.name === name && listener.id === id) {
            const current = table(name).get(id);
            listener.onData(current ? JSON.parse(JSON.stringify(current)) : null);
          }
        } else {
          listener.onDocs(snapshot(listener));
        }
      }));
    },
    async commit(name, { set = [], remove = [] }) {
      if (failures.length) throw failures.shift();
      const rows = table(name);
      set.forEach(({ id, data }) => rows.set(id, JSON.parse(JSON.stringify(data))));
      remove.forEach((id) => rows.delete(id));
      listeners.forEach((listener) => queueMicrotask(() => {
        if (!listeners.has(listener)) return;
        if (listener.isDoc) {
          if (listener.name === name) {
            const current = table(name).get(listener.id);
            listener.onData(current ? JSON.parse(JSON.stringify(current)) : null);
          }
        } else {
          listener.onDocs(snapshot(listener));
        }
      }));
    },
    /** Test helper: forget everything, including listeners and queued failures. */
    reset() { collections.clear(); listeners.clear(); failures.length = 0; },
    /** Test helper: make the next write fail. */
    failNextWrite(error = new Error('write failed')) { failures.push(error); },
    /** Test helper: read what is stored, ignoring scopes. */
    dump(name) { return Object.fromEntries(table(name)); },
    /** Test helper: put a document in directly, as another user or a function would. */
    seed(name, id, data) { table(name).set(id, JSON.parse(JSON.stringify(data))); notify(); },
    listenerCount: () => listeners.size,
  };
}
