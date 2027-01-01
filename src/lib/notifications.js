/**
 * One notification feed for every role. Each notification belongs to one recipient (a role plus an
 * account id) and is saved with the channels that person chose, so a server can later send the
 * email and push copies without making new decisions. Pure functions only.
 */

export const CATEGORIES = [
  { key: 'bookings', label: 'Bookings and stays', hint: 'Requests, confirmations, cancellations and date changes' },
  { key: 'messages', label: 'Messages', hint: 'New chat messages and notices' },
  { key: 'tasks', label: 'Tasks and on-site work', hint: 'Jobs assigned to you and progress on them' },
  { key: 'calendar', label: 'Calendar and listing changes', hint: 'Holds, blocked dates and edits to properties' },
  { key: 'reviews', label: 'Reviews', hint: 'New reviews and replies' },
  { key: 'team', label: 'Team and connections', hint: 'Invites, joins and agent–owner requests' },
];

export const CHANNELS = [
  { key: 'desktop', label: 'Browser alerts', hint: 'Pop-ups while Clariva is open in another tab' },
  { key: 'email', label: 'Email', hint: 'Starts working when accounts move online' },
  { key: 'mobile', label: 'Phone push', hint: 'Starts working with the mobile app' },
];

export const DEFAULT_PREFS = {
  bookings: true, messages: true, tasks: true, calendar: true, reviews: true, team: true, desktop: true, email: true, mobile: true,
};

export const MAX_NOTIFICATIONS = 300;

const CATEGORY_KEYS = CATEGORIES.map((item) => item.key);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const recipientKey = (recipient) => `${recipient.role}:${recipient.id}`;

export const isNotificationArray = (value) => Array.isArray(value) && value.every((item) => (
  isObject(item)
  && typeof item.id === 'string'
  && ['agent', 'owner', 'client', 'field'].includes(item.recipientRole)
  && typeof item.recipientId === 'string'
  && CATEGORY_KEYS.includes(item.category)
  && typeof item.title === 'string'
  && typeof item.createdAt === 'string'
  && (item.readAt === null || typeof item.readAt === 'string')
));

export const isPrefsMap = (value) => isObject(value) && Object.values(value).every(isObject);

/** A person's settings: defaults, then the old single-device settings, then their own choices. */
export function resolvePrefs(map = {}, recipient, legacy = {}) {
  const own = map[recipientKey(recipient)] || {};
  return { ...DEFAULT_PREFS, ...legacy, ...own };
}

/**
 * Adds a notification for each recipient who should get one. Skips the person who caused it, anyone
 * who turned the category off, and repeats of a still-unread notification with the same dedupeKey.
 */
export function addNotifications(list, {
  recipients, category, title, body = '', view = '', dedupeKey = '',
}, { actor = null, prefsOf, now = new Date().toISOString() } = {}) {
  if (!CATEGORY_KEYS.includes(category)) return { list, created: [] };
  const seen = new Set();
  const created = [];
  recipients.forEach((recipient) => {
    if (!recipient || !recipient.role || !recipient.id) return;
    const key = recipientKey(recipient);
    if (seen.has(key)) return;
    seen.add(key);
    if (actor && recipientKey(actor) === key) return;
    const prefs = prefsOf ? prefsOf(recipient) : DEFAULT_PREFS;
    if (prefs[category] === false) return;
    if (dedupeKey && list.some((item) => item.dedupeKey === dedupeKey && !item.readAt && recipientKey({ role: item.recipientRole, id: item.recipientId }) === key)) return;
    created.push({
      id: `NT-${(Date.parse(now) || Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      recipientRole: recipient.role,
      recipientId: recipient.id,
      category,
      title: String(title).slice(0, 120),
      body: String(body).slice(0, 300),
      view: recipient.view || view || '',
      ...(dedupeKey ? { dedupeKey } : {}),
      createdAt: now,
      readAt: null,
      deliver: { email: prefs.email !== false, push: prefs.mobile !== false },
    });
  });
  if (!created.length) return { list, created };
  let next = [...list, ...created];
  if (next.length > MAX_NOTIFICATIONS) {
    const overflow = next.length - MAX_NOTIFICATIONS;
    const dropIds = new Set([
      ...next.filter((item) => item.readAt).slice(0, overflow).map((item) => item.id),
    ]);
    if (dropIds.size < overflow) next.slice(0, overflow - dropIds.size).forEach((item) => dropIds.add(item.id));
    next = next.filter((item) => !dropIds.has(item.id));
  }
  return { list: next, created };
}

export const forRecipient = (list, recipient) => list
  .filter((item) => item.recipientRole === recipient.role && item.recipientId === recipient.id)
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const unreadCount = (list, recipient) => forRecipient(list, recipient).filter((item) => !item.readAt).length;

/** Marks one notification (by id) or all of a person's notifications as read. */
export function markRead(list, recipient, id = null, now = new Date().toISOString()) {
  return list.map((item) => (
    item.recipientRole === recipient.role && item.recipientId === recipient.id
    && !item.readAt && (id === null || item.id === id)
      ? { ...item, readAt: now }
      : item
  ));
}

const VIEW_NOTIFICATION_ALIASES = {
  'owner-onsite-chat': ['owner-onsite-chat', 'owner-messages'],
  'owner-messages': ['owner-messages', 'owner-onsite-chat'],
  'client-notifications': ['client-notifications', 'client-booking'],
};

/** Marks unread notifications belonging to a recipient as read when they open the matching page. */
export function markReadForView(list, recipient, view, now = new Date().toISOString()) {
  if (!recipient?.role || !recipient?.id || !view || view === 'notifications') return list;
  const matchViews = new Set(VIEW_NOTIFICATION_ALIASES[view] || [view]);
  let changed = false;
  const next = list.map((item) => {
    if (item.recipientRole !== recipient.role || item.recipientId !== recipient.id || item.readAt) return item;
    const matchesView = Boolean(item.view && matchViews.has(item.view));
    const matchesClientBookings = view === 'client-notifications' && item.category === 'bookings';
    if (!matchesView && !matchesClientBookings) return item;
    changed = true;
    return { ...item, readAt: now };
  });
  return changed ? next : list;
}

export const clearRead = (list, recipient) => list.filter((item) => !(
  item.recipientRole === recipient.role && item.recipientId === recipient.id && item.readAt
));
