/**
 * Pure scheduling, templating, and due-delivery logic for Clariva's
 * automatic messages (Owners, Agents, and Sub-agents).
 */

export const SCHEDULE_TRIGGERS = [
  { id: 'one_time', label: 'One-time date & time', needsOffset: false, isStayTrigger: false },
  { id: 'before_check_in', label: 'Before check-in', needsOffset: true, isStayTrigger: true },
  { id: 'on_check_in', label: 'On check-in day', needsOffset: false, isStayTrigger: true },
  { id: 'before_check_out', label: 'Before check-out', needsOffset: true, isStayTrigger: true },
  { id: 'after_check_out', label: 'After check-out', needsOffset: true, isStayTrigger: true },
];

export const MESSAGE_PRESETS = [
  {
    id: 'pre-arrival',
    label: 'Pre-arrival guide',
    audience: 'guest',
    trigger: 'before_check_in',
    offsetDays: 1,
    sendTime: '12:00',
    title: 'Pre-arrival details',
    body: 'Hi {{guestName}}, we look forward to hosting you at {{listingName}} tomorrow! Check-in starts at {{checkInTime}}. {{instructions}}',
  },
  {
    id: 'welcome',
    label: 'Check-in welcome',
    audience: 'guest',
    trigger: 'on_check_in',
    offsetDays: 0,
    sendTime: '15:00',
    title: 'Welcome note',
    body: 'Welcome to {{listingName}}, {{guestName}}! Wi-Fi network: {{wifiName}} · Password: {{wifiPassword}}. Message us anytime if you need help.',
  },
  {
    id: 'checkout-reminder',
    label: 'Check-out reminder',
    audience: 'guest',
    trigger: 'before_check_out',
    offsetDays: 0,
    sendTime: '08:30',
    title: 'Check-out reminder',
    body: 'Good morning {{guestName}}, a friendly reminder that check-out at {{listingName}} is at {{checkOutTime}} on {{checkOut}}. Safe travels!',
  },
  {
    id: 'thank-you',
    label: 'Post-stay thank you',
    audience: 'guest',
    trigger: 'after_check_out',
    offsetDays: 1,
    sendTime: '11:00',
    title: 'Thank you for staying',
    body: 'Thank you for staying at {{listingName}}, {{guestName}}! We would love to know how your stay went — feel free to leave a review in Clariva.',
  },
  {
    id: 'partner-update',
    label: 'Timed owner / agent update',
    audience: 'agent',
    trigger: 'one_time',
    offsetDays: 0,
    sendTime: '09:00',
    title: 'Property check-in update',
    body: 'Hi {{agentName}}, quick scheduled update regarding {{listingName}}. Please confirm everything is ready for upcoming arrivals.',
  },
];

export const TEMPLATE_TOKENS = [
  '{{guestName}}',
  '{{ownerName}}',
  '{{agentName}}',
  '{{listingName}}',
  '{{checkIn}}',
  '{{checkOut}}',
  '{{checkInTime}}',
  '{{checkOutTime}}',
  '{{wifiName}}',
  '{{wifiPassword}}',
  '{{instructions}}',
];

export function isScheduledArray(value) {
  return Array.isArray(value);
}

/** Replaces {{placeholders}} with safe text values. */
export function renderScheduledTemplate(template, vars = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const val = vars[key];
    return val != null && String(val).trim() ? String(val).trim() : '';
  }).replace(/\s{2,}/g, ' ').trim();
}

function addDaysIso(isoDate, deltaDays) {
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + deltaDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function combineDateAndTime(isoDate, timeStr = '09:00') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(String(timeStr || '09:00'));
  const hh = match ? match[1] : '09';
  const mm = match ? match[2] : '00';
  const dt = new Date(`${isoDate}T${hh}:${mm}:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Computes the exact Date when a stay-triggered message should fire for a reservation. */
export function computeTriggerDateTime(rule, reservation) {
  if (!rule || !reservation) return null;
  const offset = Math.max(0, Math.min(30, Number(rule.offsetDays) || 0));
  let targetDate = '';
  if (rule.trigger === 'before_check_in') targetDate = addDaysIso(reservation.in, -offset);
  else if (rule.trigger === 'on_check_in') targetDate = reservation.in;
  else if (rule.trigger === 'before_check_out') targetDate = addDaysIso(reservation.out, -offset);
  else if (rule.trigger === 'after_check_out') targetDate = addDaysIso(reservation.out, offset);
  else return null;
  return combineDateAndTime(targetDate, rule.sendTime || '09:00');
}

export function validateScheduledDraft(draft) {
  if (!draft) return 'Fill out the message details.';
  const title = String(draft.title || '').trim();
  const body = String(draft.body || '').trim();
  if (!title) return 'Add a short label for this scheduled message.';
  if (!body) return 'Write the message text before saving.';
  if (body.length > 2000) return 'Keep your message under 2,000 characters.';
  if (!['guest', 'owner', 'agent'].includes(draft.audience)) return 'Choose who should receive this message.';
  if (!SCHEDULE_TRIGGERS.some((item) => item.id === draft.trigger)) return 'Choose a valid schedule type.';
  if (draft.trigger === 'one_time') {
    if (!draft.sendAt) return 'Pick a date and time to send this message.';
    const parsed = new Date(draft.sendAt);
    if (Number.isNaN(parsed.getTime())) return 'Choose a valid send date and time.';
  }
  if (draft.audience !== 'guest' && draft.trigger !== 'one_time') {
    return 'Stay-based triggers apply to guests. Use a one-time date & time for owners or agents.';
  }
  return '';
}

/**
 * Finds every delivery due at or before `now` that has not already been recorded in `sentKeys`.
 * Returns an array of `{ schedule, deliveryKey, targetType, recipientId, listingId, reservationId, renderedBody }`.
 */
export function findDueDeliveries({
  schedules = [],
  reservations = [],
  listings = [],
  guests = [],
  owners = [],
  agents = [],
  now = new Date(),
  graceDays = 2,
}) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const graceMs = graceDays * 86400000;
  const due = [];

  const listingMap = new Map(listings.map((item) => [item.id, item]));
  const guestMap = new Map(guests.map((item) => [item.id, item]));
  const ownerMap = new Map(owners.map((item) => [item.id, item]));
  const agentMap = new Map(agents.map((item) => [item.id, item]));

  schedules.forEach((schedule) => {
    if (!schedule || schedule.status !== 'active') return;
    const sentKeys = new Set(Array.isArray(schedule.sentKeys) ? schedule.sentKeys : []);

    if (schedule.trigger === 'one_time') {
      const sendMs = Date.parse(schedule.sendAt);
      const key = `one_time:${schedule.id}`;
      if (!Number.isFinite(sendMs) || sendMs > nowMs || sentKeys.has(key)) return;
      const listing = schedule.listingId ? listingMap.get(schedule.listingId) : null;
      const guest = schedule.audience === 'guest' && schedule.recipientId ? guestMap.get(schedule.recipientId) : null;
      const owner = ownerMap.get(schedule.audience === 'owner' ? schedule.recipientId : (schedule.ownerId || listing?.ownerId));
      const agent = agentMap.get(schedule.audience === 'agent' ? schedule.recipientId : (schedule.agentId || listing?.agentId));
      const renderedBody = renderScheduledTemplate(schedule.body, {
        guestName: guest?.name || 'Guest',
        ownerName: owner?.name || 'Owner',
        agentName: agent?.name || 'Agent',
        listingName: listing?.name || 'your property',
        checkInTime: listing?.guestGuide?.checkIn || '14:00',
        checkOutTime: listing?.guestGuide?.checkOut || '11:00',
        wifiName: listing?.guestGuide?.wifiName || '',
        wifiPassword: listing?.guestGuide?.wifiPassword || '',
        instructions: listing?.guestGuide?.instructions || '',
      });
      if (!renderedBody) return;
      due.push({
        schedule,
        deliveryKey: key,
        targetType: schedule.audience,
        recipientId: schedule.recipientId || '',
        listingId: schedule.listingId || '',
        reservationId: '',
        renderedBody,
        completeSchedule: true,
      });
      return;
    }

    // Stay-triggered automatic guest messages.
    if (schedule.audience !== 'guest') return;
    const eligible = reservations.filter((stay) => {
      if (!stay || stay.status !== 'confirmed' || stay.offlineBooking) return false;
      if (schedule.listingId && stay.listing !== schedule.listingId) return false;
      if (schedule.recipientId && stay.guest !== schedule.recipientId) return false;
      const listing = listingMap.get(stay.listing);
      if (!listing) return false;
      if (schedule.ownerId && listing.ownerId !== schedule.ownerId) return false;
      if (schedule.senderRole === 'agent' && schedule.agentId && listing.agentId !== schedule.agentId) return false;
      return true;
    });

    eligible.forEach((stay) => {
      const triggerAt = computeTriggerDateTime(schedule, stay);
      if (!triggerAt) return;
      const triggerMs = triggerAt.getTime();
      if (triggerMs > nowMs) return;
      // Avoid blasting years-old historical stays when creating a new automation.
      if (nowMs - triggerMs > graceMs) return;
      const key = `stay:${stay.id}:${schedule.trigger}:${schedule.offsetDays || 0}`;
      if (sentKeys.has(key)) return;
      const listing = listingMap.get(stay.listing);
      const guest = guestMap.get(stay.guest);
      const owner = ownerMap.get(listing?.ownerId);
      const agent = agentMap.get(listing?.agentId);
      const renderedBody = renderScheduledTemplate(schedule.body, {
        guestName: guest?.name || 'Guest',
        ownerName: owner?.name || 'Owner',
        agentName: agent?.name || 'Agent',
        listingName: listing?.name || 'your stay',
        checkIn: stay.in,
        checkOut: stay.out,
        checkInTime: listing?.guestGuide?.checkIn || '14:00',
        checkOutTime: listing?.guestGuide?.checkOut || '11:00',
        wifiName: listing?.guestGuide?.wifiName || '',
        wifiPassword: listing?.guestGuide?.wifiPassword || '',
        instructions: listing?.guestGuide?.instructions || '',
      });
      if (!renderedBody) return;
      due.push({
        schedule,
        deliveryKey: key,
        targetType: 'guest',
        recipientId: stay.guest,
        listingId: stay.listing,
        reservationId: stay.id,
        renderedBody,
        completeSchedule: false,
      });
    });
  });

  return due;
}
