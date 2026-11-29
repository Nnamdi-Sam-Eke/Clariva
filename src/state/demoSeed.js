import { SEED_RAW, SEED_SHIFT_DAYS, shiftSeedDate } from '../data';

function daysBetween(fromISO, toISO) {
  return Math.round(
    (new Date(`${toISO.slice(0, 10)}T00:00:00`).getTime() - new Date(`${fromISO.slice(0, 10)}T00:00:00`).getTime()) / 86400000,
  );
}

function readList(key) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || 'null');
    return Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    return null;
  }
}

/**
 * Works out how far a saved list of seeded records has drifted from "today" by comparing the
 * first seeded record it finds with the original seed. Returns the number of days to roll forward.
 */
function driftDays(list, raw, probeField) {
  const seeded = new Map(raw.map((item) => [item.id, item]));
  const probe = list.find((item) => seeded.has(item.id) && typeof item[probeField] === 'string' && item[probeField]);
  if (!probe) return 0;
  const savedShift = daysBetween(seeded.get(probe.id)[probeField], probe[probeField]);
  return SEED_SHIFT_DAYS - savedShift;
}

/**
 * Keeps the *saved* demo relative to today. Seeded records (never the ones you create) are moved
 * forward by however far they have drifted, so the calendar, upcoming stays and notices always
 * look live. Safe to call on every page load; it does nothing when the demo is already current.
 */
export function rollDemoSeedForward() {
  if (typeof window === 'undefined') return;
  const targets = [
    ['clariva.reservations.v1', SEED_RAW.reservations, ['in', 'out'], 'in'],
    ['clariva.maintenance-blocks.v1', SEED_RAW.maintenanceBlocks, ['in', 'out', 'createdAt'], 'in'],
    ['clariva.notices.v1', SEED_RAW.notices, ['date', 'createdAt'], 'date'],
    ['clariva.field-messages.v1', SEED_RAW.fieldMessages, ['at'], 'at'],
  ];
  targets.forEach(([key, raw, fields, probe]) => {
    try {
      const list = readList(key);
      if (!list) return;
      const days = driftDays(list, raw, probe);
      if (!days) return;
      const seeded = new Set(raw.map((item) => item.id));
      window.localStorage.setItem(key, JSON.stringify(list.map((item) => {
        if (!seeded.has(item.id)) return item;
        const next = { ...item };
        fields.forEach((field) => { if (next[field]) next[field] = shiftSeedDate(next[field], days); });
        if (Array.isArray(next.tasks)) {
          next.tasks = next.tasks.map((task) => (task.dueDate ? { ...task, dueDate: shiftSeedDate(task.dueDate, days) } : task));
        }
        return next;
      })));
    } catch (error) {
      /* leave this collection as it was */
    }
  });
}
