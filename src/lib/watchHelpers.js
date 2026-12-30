/**
 * Two small helpers for reading from Firestore under tighter security rules.
 *
 * watchMany: one list from several queries. A rule can only be proven for a query that states who it is for, so a
 * person who may read two kinds of document (an agent: those they manage, and those open to partners) runs two
 * queries and sees one merged list.
 *
 * startPolling: for people who may not query a collection at all (field workers), a server function returns what
 * they may see; this asks again every minute, when the page comes back into view, and on demand.
 */

/** Subscribes to every query and reports the merged, de-duplicated list once each has answered. */
export function watchMany(queries, { subscribe, map }, onChange, onError) {
  const results = new Map();
  const stops = queries.map((query, index) => subscribe(query, (snapshot) => {
    results.set(index, snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })));
    if (results.size < queries.length) return;
    const merged = new Map();
    [...results.keys()].sort().forEach((key) => results.get(key).forEach((entry) => merged.set(entry.id, entry)));
    onChange([...merged.values()].map(map));
  }, onError));
  return () => stops.forEach((stop) => stop && stop());
}

/** Reuses one answer for a short while, so two screens asking at once cause one call. */
export function shareFor(fetcher, ttlMs = 3000) {
  let at = 0;
  let pending = null;
  return () => {
    if (pending && Date.now() - at < ttlMs) return pending;
    at = Date.now();
    pending = Promise.resolve(fetcher()).catch((error) => { pending = null; throw error; });
    return pending;
  };
}

export function startPolling(fetcher, onResult, onError, { intervalMs = 60000, target = typeof window === 'undefined' ? null : window } = {}) {
  let active = true;
  let running = false;
  const run = async () => {
    if (!active || running) return;
    running = true;
    try {
      const result = await fetcher();
      if (active) onResult(result);
    } catch (error) {
      if (active && onError) onError(error);
    } finally {
      running = false;
    }
  };
  run();
  const timer = setInterval(run, intervalMs);
  if (target) target.addEventListener('focus', run);
  return () => {
    active = false;
    clearInterval(timer);
    if (target) target.removeEventListener('focus', run);
  };
}
