/**
 * Field-worker invites and team links: the rules for who may do what, as plain functions.
 *
 * Every field worker has their own account. An owner or agent makes a single-use invite link; the worker
 * signs up (or signs in), opens it, and is linked to whoever invited them. The callable functions in
 * ../index.js read documents, hand them to a plan function here, and apply the result in a transaction,
 * so the decisions are unit tested without a Firebase emulator (see src/functionsInvites.test.js).
 */
const { PlanError } = require('./links');

const INVITE_TTL_DAYS = 14;
const DAY_MS = 86400000;

const clean = (value, max) => String(value === undefined || value === null ? '' : value).trim().slice(0, max);

/** 'pending' | 'accepted' | 'revoked' | 'expired' */
function inviteState(invite, now) {
  if (invite.status !== 'pending') return invite.status;
  return invite.expiresAt <= now ? 'expired' : 'pending';
}

const isPrincipal = (actor) => actor.role === 'owner' || actor.role === 'agent';

/** An owner, or an agent, makes a single-use invite. Returns the invite document. */
function planCreateInvite({
  actor, label, roleTitle, token, now,
}) {
  if (!isPrincipal(actor)) throw new PlanError('permission-denied', 'Only owners and agents can invite field workers.');
  if (typeof token !== 'string' || token.length < 20) throw new PlanError('internal', 'Could not create the invite.');
  if (label !== undefined && label !== null && typeof label !== 'string') throw new PlanError('invalid-argument', 'The label must be text.');
  if (roleTitle !== undefined && roleTitle !== null && typeof roleTitle !== 'string') throw new PlanError('invalid-argument', 'The job title must be text.');
  const stamp = Date.parse(now);
  return {
    token,
    kind: 'field',
    inviterRole: actor.role,
    inviterId: actor.profileId,
    inviterUid: actor.uid,
    label: clean(label, 80),
    roleTitle: clean(roleTitle, 60) || 'Field worker',
    status: 'pending',
    createdAt: now,
    expiresAt: new Date(stamp + INVITE_TTL_DAYS * DAY_MS).toISOString(),
  };
}

/** What someone opening the link may see before they have signed in: nothing that identifies anyone's account. */
function planGetInvite({ invite, inviterName, now }) {
  if (!invite) throw new PlanError('not-found', 'This invite link is not valid.');
  return {
    state: inviteState(invite, now),
    inviterName: clean(inviterName, 80) || 'Your host',
    inviterRole: invite.inviterRole,
    label: invite.label || '',
    roleTitle: invite.roleTitle || 'Field worker',
  };
}

const STATE_MESSAGES = {
  accepted: 'This invite has already been used.',
  revoked: 'This invite was cancelled by the person who sent it.',
  expired: 'This invite has expired. Ask for a new one.',
};

/**
 * A signed-in field worker joins through an invite. Returns the invite fields to change and the link to
 * write (null if they were already on that team).
 */
function planAcceptInvite({
  actor, emailVerified, invite, staffName, inviterName, existingLink = null, now,
}) {
  if (!invite) throw new PlanError('not-found', 'This invite link is not valid.');
  if (actor.role !== 'field') {
    throw new PlanError('permission-denied', 'Only an on-site worker account can join a field team. Sign up with the On-site role.');
  }
  if (emailVerified !== true) throw new PlanError('failed-precondition', 'Verify your email address first, then open the invite link again.');
  const state = inviteState(invite, now);
  if (state !== 'pending') throw new PlanError('failed-precondition', STATE_MESSAGES[state] || 'This invite is no longer valid.');
  const inviteUpdate = {
    status: 'accepted', acceptedBy: actor.profileId, acceptedUid: actor.uid, acceptedAt: now,
  };
  if (existingLink) return { inviteUpdate, link: null, isNewLink: false };
  return {
    inviteUpdate,
    isNewLink: true,
    link: {
      principalRole: invite.inviterRole,
      principalId: invite.inviterId,
      principalUid: invite.inviterUid || '',
      // Kept on the link because a worker cannot read other people's accounts.
      principalName: clean(inviterName, 80),
      staffId: actor.profileId,
      staffUid: actor.uid,
      staffName: clean(staffName, 80) || 'Field worker',
      inviteId: invite.id || '',
      createdAt: now,
    },
  };
}

/** The person who sent an invite can cancel it while it is still waiting. */
function planRevokeInvite({ actor, invite }) {
  if (!invite) throw new PlanError('not-found', 'That invite no longer exists.');
  if (!isPrincipal(actor) || invite.inviterRole !== actor.role || invite.inviterId !== actor.profileId) {
    throw new PlanError('permission-denied', 'Only the person who sent an invite can cancel it.');
  }
  if (invite.status !== 'pending') throw new PlanError('failed-precondition', 'Only a waiting invite can be cancelled.');
  return { status: 'revoked' };
}

/** Who is ending a team link: the owner or agent (removing someone) or the worker (leaving). */
function planRemoveLink({ actor, link }) {
  if (!link) throw new PlanError('not-found', 'That team link no longer exists.');
  if (isPrincipal(actor) && link.principalRole === actor.role && link.principalId === actor.profileId) return { by: 'principal' };
  if (actor.role === 'field' && link.staffId === actor.profileId) return { by: 'staff' };
  throw new PlanError('permission-denied', 'You can only change your own team.');
}

/**
 * When a worker leaves a team, jobs that team gave them go back to unassigned. Only jobs on that team's
 * homes change. `tasks` are owner-task documents; `reservations` carry per-stay tasks.
 */
function planRelease({
  staffId, homeIds, tasks = [], reservations = [],
}) {
  const homes = new Set(homeIds);
  let released = 0;
  const taskUpdates = [];
  tasks.forEach((task) => {
    if (task.assigneeId !== staffId || !homes.has(task.listingId)) return;
    released += 1;
    taskUpdates.push({ id: task.id, change: { assigneeId: null, assigneeUid: null, assigneeName: null } });
  });
  const reservationUpdates = [];
  reservations.forEach((reservation) => {
    const home = reservation.listingId || reservation.listing;
    if (!homes.has(home) || !(reservation.tasks || []).some((task) => task.assignee === staffId)) return;
    const next = reservation.tasks.map((task) => {
      if (task.assignee !== staffId) return task;
      released += 1;
      const { assignee, ...rest } = task;
      return rest;
    });
    reservationUpdates.push({ id: reservation.id, tasks: next });
  });
  return { taskUpdates, reservationUpdates, released };
}

/** The properties a team's workers may see: an owner's own, or an agent's own (those with no owner). */
function homesFor(link, listings) {
  return listings
    .filter((listing) => (link.principalRole === 'owner'
      ? listing.ownerId === link.principalId
      : listing.agentId === link.principalId && !listing.ownerId))
    .map((listing) => listing.id);
}

const FIELD_RESERVATION_FIELDS = ['listingId', 'in', 'out', 'status', 'tasks', 'guestName'];

/** Builds the stripped-down workspace view (homes and job-relevant stay fields) for a signed-in field worker. */
function planFieldWorkspace({
  links = [], listingsByPrincipal = {}, reservations = [],
} = {}) {
  const listingsById = new Map();
  links.forEach((link) => {
    const key = `${link.principalRole}:${link.principalId}`;
    const candidates = Array.isArray(listingsByPrincipal[key]) ? listingsByPrincipal[key] : [];
    const allowed = new Set(homesFor(link, candidates));
    candidates.forEach((listing) => {
      if (allowed.has(listing.id) && !listingsById.has(listing.id)) {
        listingsById.set(listing.id, listing);
      }
    });
  });
  const allowedHomeIds = new Set(listingsById.keys());
  const projectedReservations = reservations
    .filter((stay) => allowedHomeIds.has(stay.listingId || stay.listing))
    .map((stay) => {
      const next = { id: stay.id };
      FIELD_RESERVATION_FIELDS.forEach((field) => {
        if (stay[field] !== undefined) next[field] = stay[field];
      });
      return next;
    });
  return {
    listings: [...listingsById.values()],
    reservations: projectedReservations,
  };
}

module.exports = {
  INVITE_TTL_DAYS,
  FIELD_RESERVATION_FIELDS,
  inviteState,
  planCreateInvite,
  planGetInvite,
  planAcceptInvite,
  planRevokeInvite,
  planRemoveLink,
  planRelease,
  homesFor,
  planFieldWorkspace,
};
