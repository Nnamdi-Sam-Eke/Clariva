/**
 * Stage 3 server-side notification, review, and audit-history planning helpers.
 *
 * Pure functions only, so every rule (preference honoring, dedupe, completed-stay review checks,
 * one-reply limits, listing diff summaries) is unit tested without a Firebase emulator
 * (see src/functionsRecords.test.js).
 */
const { PlanError } = require('./links');

const CATEGORIES = ['bookings', 'messages', 'tasks', 'calendar', 'reviews', 'team'];
const ROLES = ['agent', 'owner', 'client', 'field'];

const DEFAULT_PREFS = {
  bookings: true,
  messages: true,
  tasks: true,
  calendar: true,
  reviews: true,
  team: true,
  desktop: true,
  email: false,
  mobile: true,
};

const recipientKey = (role, id) => `${role}:${id}`;

/** Resolves a recipient's stored preferences from userSettings/{uid}.notifPrefsMap. */
function resolveUserPrefs(notifPrefsMap, role, profileId) {
  const normalizedRole = role === 'subagent' ? 'agent' : role;
  const map = notifPrefsMap && typeof notifPrefsMap === 'object' ? notifPrefsMap : {};
  const own = map[recipientKey(normalizedRole, profileId)];
  return {
    ...DEFAULT_PREFS,
    ...(own && typeof own === 'object' && !Array.isArray(own) ? own : {}),
  };
}

/**
 * Plans notification documents for one event.
 * - Skips the actor who caused the event.
 * - Honors each recipient's own preferences (passed in prefsByRecipient).
 * - Skips duplicates when the same recipient already has an unread notification with the same dedupeKey.
 * - Delivery is in-app only (email/push stay false in Stage 3).
 */
function planNotifications({
  recipients = [],
  category,
  title,
  body = '',
  view = '',
  dedupeKey = '',
  actor = null,
  prefsByRecipient = {},
  existingUnreadKeys = new Set(),
  now = new Date().toISOString(),
  makeId = (index) => `NT-${(Date.parse(now) || Date.now()).toString(36)}-${index}-${Math.random().toString(36).slice(2, 7)}`,
}) {
  if (!CATEGORIES.includes(category)) return [];
  const actorRole = actor?.role === 'subagent' ? 'agent' : actor?.role;
  const actorKey = actor && actorRole && actor.id ? recipientKey(actorRole, actor.id) : '';
  const seen = new Set();
  const created = [];

  recipients.forEach((recipient) => {
    if (!recipient || !recipient.id) return;
    const role = recipient.role === 'subagent' ? 'agent' : recipient.role;
    if (!ROLES.includes(role)) return;
    const key = recipientKey(role, recipient.id);
    if (seen.has(key)) return;
    seen.add(key);
    if (actorKey && key === actorKey) return;

    const prefs = prefsByRecipient[key]
      ? { ...DEFAULT_PREFS, ...prefsByRecipient[key] }
      : DEFAULT_PREFS;
    if (prefs[category] === false) return;

    if (dedupeKey && existingUnreadKeys.has(`${key}|${dedupeKey}`)) return;

    created.push({
      id: makeId(created.length),
      recipientRole: role,
      recipientId: recipient.id,
      category,
      title: String(title || '').slice(0, 120),
      body: String(body || '').slice(0, 300),
      view: String(recipient.view || view || '').slice(0, 80),
      ...(dedupeKey ? { dedupeKey: String(dedupeKey).slice(0, 160) } : {}),
      createdAt: now,
      readAt: null,
      deliver: { email: false, push: prefs.mobile !== false },
    });
  });

  return created;
}

/** Validates and plans a guest stay review (completed confirmed stay only, one review per stay). */
function planStayReview({
  actor,
  reservation,
  listing,
  existingReview = null,
  rating,
  comment,
  today = new Date().toISOString().slice(0, 10),
  now = new Date().toISOString(),
}) {
  if (!actor || actor.role !== 'client') {
    throw new PlanError('permission-denied', 'Only guests can review completed stays.');
  }
  if (!reservation) {
    throw new PlanError('not-found', 'This reservation no longer exists.');
  }
  if (reservation.guestId !== actor.profileId) {
    throw new PlanError('permission-denied', 'You can only review your own stays.');
  }
  if (reservation.status !== 'confirmed' || typeof reservation.out !== 'string' || reservation.out >= today) {
    throw new PlanError('failed-precondition', 'Reviews are available only for your completed confirmed stays.');
  }
  if (existingReview) {
    throw new PlanError('already-exists', 'A review has already been submitted for this stay.');
  }
  const stars = Number(rating);
  const text = typeof comment === 'string' ? comment.trim() : '';
  if (!Number.isInteger(stars) || stars < 1 || stars > 5 || !text || text.length > 1000) {
    throw new PlanError('invalid-argument', 'Choose a 1–5 star rating and enter a review of up to 1,000 characters.');
  }
  const listingId = reservation.listingId || reservation.listing || '';
  return {
    id: `review-${reservation.id}`,
    data: {
      reservationId: reservation.id,
      guest: actor.profileId,
      listing: listingId,
      ownerId: (listing && typeof listing.ownerId === 'string' ? listing.ownerId : '') || (typeof reservation.ownerId === 'string' ? reservation.ownerId : ''),
      agentId: (listing && typeof listing.agentId === 'string' ? listing.agentId : '') || (typeof reservation.agentId === 'string' ? reservation.agentId : ''),
      published: listing ? listing.published !== false : true,
      rating: stars,
      comment: text,
      createdAt: now,
    },
  };
}

const actorManagesListing = (actor, listing) => Boolean(actor && listing && (
  (actor.role === 'owner' && listing.ownerId === actor.profileId)
  || ((actor.role === 'agent' || actor.role === 'subagent') && listing.agentId === actor.profileId)
));

/** Validates and plans a single host response to a guest stay review. */
function planReviewResponse({
  actor,
  review,
  listing,
  existingResponse = null,
  text,
  now = new Date().toISOString(),
}) {
  if (!review) throw new PlanError('not-found', 'This review no longer exists.');
  if (!actorManagesListing(actor, listing)) {
    throw new PlanError('permission-denied', 'You can only respond to reviews for listings you manage.');
  }
  if (existingResponse) {
    throw new PlanError('already-exists', 'You have already replied to this review.');
  }
  const body = typeof text === 'string' ? text.trim() : '';
  if (!body || body.length > 1000) {
    throw new PlanError('invalid-argument', 'Enter a response of up to 1,000 characters.');
  }
  const normalizedRole = actor.role === 'subagent' ? 'agent' : actor.role;
  return {
    id: `response-${review.id}`,
    data: {
      reviewId: review.id,
      listingId: review.listing,
      ownerId: typeof listing.ownerId === 'string' ? listing.ownerId : '',
      agentId: typeof listing.agentId === 'string' ? listing.agentId : '',
      published: listing.published !== false,
      actorRole: normalizedRole,
      actorId: actor.profileId,
      text: body,
      createdAt: now,
    },
  };
}

/** Validates and plans an owner's review of a connected agent (one per owner-agent pair; editing updates it). */
function planAgentReview({
  actor,
  agentId,
  connected = false,
  rating,
  text = '',
  existingReview = null,
  now = new Date().toISOString(),
}) {
  if (!actor || actor.role !== 'owner') {
    throw new PlanError('permission-denied', 'Only owners can review agents.');
  }
  if (typeof agentId !== 'string' || !agentId) {
    throw new PlanError('invalid-argument', 'Choose an agent to review.');
  }
  if (!connected) {
    throw new PlanError('failed-precondition', 'You can review an agent once they manage one of your properties.');
  }
  const stars = Number(rating);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new PlanError('invalid-argument', 'Choose a rating from 1 to 5 stars.');
  }
  const body = typeof text === 'string' ? text.trim() : '';
  if (body.length > 1000) {
    throw new PlanError('invalid-argument', 'Reviews can be up to 1,000 characters.');
  }
  const id = existingReview?.id || `agent-review-${actor.profileId}-${agentId}`;
  return {
    id,
    updated: Boolean(existingReview),
    data: {
      agentId,
      ownerId: actor.profileId,
      rating: stars,
      text: body,
      createdAt: existingReview?.createdAt || now,
      ...(existingReview ? { updatedAt: now } : {}),
      ...(existingReview?.reply ? { reply: existingReview.reply } : {}),
    },
  };
}

/** Validates and plans a single reply from the reviewed agent. */
function planAgentReviewReply({
  actor,
  review,
  text,
  now = new Date().toISOString(),
}) {
  if (!review) throw new PlanError('not-found', 'This review no longer exists.');
  if (!actor || !['agent', 'subagent'].includes(actor.role) || review.agentId !== actor.profileId) {
    throw new PlanError('permission-denied', 'You can only reply to reviews of you.');
  }
  if (review.reply && typeof review.reply.text === 'string' && review.reply.text) {
    throw new PlanError('already-exists', 'You have already replied to this review.');
  }
  const body = typeof text === 'string' ? text.trim() : '';
  if (!body || body.length > 600) {
    throw new PlanError('invalid-argument', 'Write a reply of up to 600 characters.');
  }
  return { reply: { text: body, at: now } };
}

/** Builds an immutable auditHistory document. */
function buildAuditEntry({
  actorRole = 'system',
  actorId = 'system',
  entityType,
  entityId,
  listingId = '',
  ownerId = '',
  agentId = '',
  action,
  details = '',
  now = new Date().toISOString(),
}) {
  const normalizedRole = actorRole === 'subagent' ? 'agent' : actorRole;
  return {
    actorRole: String(normalizedRole || 'system'),
    actorId: String(actorId || 'system'),
    entityType: String(entityType || 'listing'),
    entityId: String(entityId || ''),
    listingId: String(listingId || ''),
    ...(ownerId ? { ownerId: String(ownerId) } : {}),
    ...(agentId ? { agentId: String(agentId) } : {}),
    action: String(action || ''),
    details: String(details || '').slice(0, 500),
    createdAt: now,
  };
}

const WATCHED_LISTING_FIELDS = [
  ['name', 'name'],
  ['type', 'property type'],
  ['rate', 'nightly rate'],
  ['currency', 'currency'],
  ['location', 'location'],
  ['published', 'visibility'],
  ['partnerOpen', 'partner availability'],
  ['partnerMaxMarkup', 'max partner markup'],
  ['cleaningFee', 'cleaning fee'],
  ['minNights', 'minimum stay'],
  ['cancellationPolicy', 'cancellation policy'],
  ['instantBook', 'instant book'],
  ['agentId', 'managing agent'],
  ['ownerId', 'owner'],
];

/** Compares two listing snapshots and returns human-readable changed labels. */
function diffListingFields(before = {}, after = {}) {
  const changed = [];
  WATCHED_LISTING_FIELDS.forEach(([field, label]) => {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) {
      changed.push(label);
    }
  });
  if (JSON.stringify(before.photos || []) !== JSON.stringify(after.photos || [])) changed.push('photos');
  if (JSON.stringify(before.amenities || []) !== JSON.stringify(after.amenities || [])) changed.push('amenities');
  if (JSON.stringify(before.guestGuide || {}) !== JSON.stringify(after.guestGuide || {})) changed.push('guest guide');
  return changed;
}

/** Builds a OneSignal REST API push notification payload targeting a user's external_id (Firebase uid). */
function buildOneSignalPayload(notificationId, data = {}, { appId, externalUserId, appUrl = '' } = {}) {
  const title = String(data.title || 'Clariva update').slice(0, 120);
  const body = String(data.body || '').slice(0, 300);
  const view = String(data.view || '').slice(0, 80);
  const category = String(data.category || '').slice(0, 40);
  const cleanBase = String(appUrl || '').replace(/\/+$/, '');
  const url = cleanBase ? (view ? `${cleanBase}/?view=${encodeURIComponent(view)}` : cleanBase) : '';

  return {
    app_id: String(appId || ''),
    target_channel: 'push',
    include_aliases: { external_id: [String(externalUserId || '')] },
    headings: { en: title },
    contents: { en: body || title },
    ...(url ? { url } : {}),
    data: {
      notificationId: String(notificationId || ''),
      view,
      category,
    },
  };
}

module.exports = {
  CATEGORIES,
  DEFAULT_PREFS,
  recipientKey,
  resolveUserPrefs,
  planNotifications,
  planStayReview,
  planReviewResponse,
  planAgentReview,
  planAgentReviewReply,
  buildAuditEntry,
  diffListingFields,
  buildOneSignalPayload,
};
