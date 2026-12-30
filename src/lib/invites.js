/**
 * Field-worker invites. An owner (or an agent, for properties the agent created themselves) makes a
 * single-use link. Whoever opens it either creates a field profile or joins with an existing one,
 * and is linked to the person who invited them. One worker can belong to several teams.
 */

export const INVITE_TTL_DAYS = 14;
const DAY_MS = 86400000;

export function newToken() {
  const bytes = new Uint8Array(15);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 24);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isInviteArray = (value) => Array.isArray(value) && value.every((invite) => (
  isObject(invite)
  && typeof invite.id === 'string' && typeof invite.token === 'string'
  && ['owner', 'agent'].includes(invite.inviterRole) && typeof invite.inviterId === 'string'
  && ['pending', 'accepted', 'revoked'].includes(invite.status)
  && typeof invite.createdAt === 'string' && typeof invite.expiresAt === 'string'
));

export const isFieldLinkArray = (value) => Array.isArray(value) && value.every((link) => (
  isObject(link) && typeof link.id === 'string'
  && ['owner', 'agent'].includes(link.principalRole)
  && typeof link.principalId === 'string' && typeof link.staffId === 'string'
));

export const isStaffArray = (value) => Array.isArray(value) && value.every((staff) => (
  isObject(staff) && typeof staff.id === 'string' && typeof staff.name === 'string'
));

export function createInvite({ inviterRole, inviterId, label = '', roleTitle = 'Field worker' }, now = new Date().toISOString()) {
  const stamp = Date.parse(now) || Date.now();
  return {
    id: `INV-${stamp.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    token: newToken(),
    kind: 'field',
    inviterRole,
    inviterId,
    label: String(label).trim().slice(0, 80),
    roleTitle: String(roleTitle).trim().slice(0, 60) || 'Field worker',
    status: 'pending',
    createdAt: now,
    expiresAt: new Date(stamp + INVITE_TTL_DAYS * DAY_MS).toISOString(),
  };
}

/** 'pending' | 'accepted' | 'revoked' | 'expired' */
export function inviteState(invite, now = new Date().toISOString()) {
  if (invite.status !== 'pending') return invite.status;
  return invite.expiresAt <= now ? 'expired' : 'pending';
}

export function inviteUrl(token, { origin = '', pathname = '/' } = {}) {
  return `${origin}${pathname}?invite=${encodeURIComponent(token)}`;
}

/** Which listings a worker joined through this link may see: the inviter's own properties. */
export function listingsForLink(link, listings) {
  return listings.filter((listing) => (link.principalRole === 'owner'
    ? listing.ownerId === link.principalId
    : listing.agentId === link.principalId && !listing.ownerId));
}

/**
 * Accepts an invite. `mode` 'new' creates a profile from `person`; 'existing' joins with `staffId`.
 * Returns { error } or { invite, staff, staffId, link } — the caller stores each piece.
 */
export function acceptInvite({
  invite, mode, person = {}, staffId = '', allStaff = [], links = [],
}, now = new Date().toISOString()) {
  const state = inviteState(invite, now);
  if (state !== 'pending') {
    return { error: { accepted: 'This invite has already been used.', revoked: 'This invite was cancelled by the person who sent it.', expired: 'This invite has expired. Ask for a new link.' }[state] };
  }
  let staff = null;
  let id = staffId;
  if (mode === 'new') {
    const name = String(person.name || '').trim();
    if (name.length < 2) return { error: 'Enter your name.' };
    if (name.length > 80) return { error: 'Names must be 80 characters or fewer.' };
    const phone = String(person.phone || '').trim();
    if (phone.length > 30 || (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone))) return { error: 'Enter a valid phone number, or leave it blank.' };
    id = `FS-${(Date.parse(now) || Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    staff = {
      id,
      name,
      role: String(person.role || invite.roleTitle || 'Field worker').trim().slice(0, 60),
      skills: [],
      phone,
      createdAt: now,
    };
  } else if (!allStaff.some((item) => item.id === staffId)) {
    return { error: 'Choose your field account.' };
  }
  const existing = links.find((link) => link.principalRole === invite.inviterRole && link.principalId === invite.inviterId && link.staffId === id);
  const link = existing || {
    id: `FL-${(Date.parse(now) || Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    principalRole: invite.inviterRole,
    principalId: invite.inviterId,
    staffId: id,
    inviteId: invite.id,
    createdAt: now,
  };
  return {
    invite: { ...invite, status: 'accepted', acceptedBy: id, acceptedAt: now },
    staff,
    staffId: id,
    link,
    isNewLink: !existing,
  };
}

/**
 * When a worker leaves (or is removed from) a team, jobs the team gave them go back to unassigned.
 * Only jobs on that team's homes change; jobs from the worker's other teams stay theirs.
 */
export function releaseJobs({ reservations, ownerTasks }, staffId, listingIds) {
  const homes = new Set(listingIds);
  let released = 0;
  const nextReservations = reservations.map((reservation) => {
    if (!homes.has(reservation.listing) || !(reservation.tasks || []).some((task) => task.assignee === staffId)) return reservation;
    return {
      ...reservation,
      tasks: reservation.tasks.map((task) => {
        if (task.assignee !== staffId) return task;
        released += 1;
        return { ...task, assignee: undefined };
      }),
    };
  });
  const nextTasks = ownerTasks.map((task) => {
    if (task.assigneeId !== staffId || !homes.has(task.listingId)) return task;
    released += 1;
    return { ...task, assigneeId: null, assigneeUid: null, assigneeName: null };
  });
  return { reservations: nextReservations, ownerTasks: nextTasks, released };
}
