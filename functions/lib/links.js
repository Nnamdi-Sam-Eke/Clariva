/**
 * Owner <-> agent management links: the rules for who may do what, as plain functions.
 *
 * The callable functions in ../index.js read the documents, hand them to a plan function here, and apply
 * what comes back inside one transaction. Keeping the decisions in plain functions means they are unit
 * tested without a Firebase emulator (see src/functionsLinks.test.js).
 */

class PlanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200;
const ownsListing = (actor, listing) => Boolean(listing) && (listing.ownerId === actor.profileId || listing.ownerUid === actor.uid);

/** An owner offers some of their properties to an agent. Returns the new link document. */
function planRequest({
  actor, agentId, listingIds, message, listingsById = {}, existingLinks = [], agentExists = false, now, newId,
}) {
  if (actor.role !== 'owner') throw new PlanError('permission-denied', 'Only an owner can ask an agent to manage properties.');
  if (!isId(agentId) || !agentExists) throw new PlanError('not-found', 'That agent could not be found.');
  const ids = Array.isArray(listingIds) ? [...new Set(listingIds)] : [];
  if (ids.length === 0 || ids.length > 25 || !ids.every(isId)) {
    throw new PlanError('invalid-argument', 'Choose at least one of your properties.');
  }
  if (message !== undefined && message !== null && (typeof message !== 'string' || message.length > 500)) {
    throw new PlanError('invalid-argument', 'The message must be 500 characters or fewer.');
  }
  if (!ids.every((id) => ownsListing(actor, listingsById[id]))) {
    throw new PlanError('permission-denied', 'You can only offer properties you own.');
  }
  if (ids.every((id) => listingsById[id].agentId === agentId)) {
    throw new PlanError('already-exists', 'That agent already manages these properties.');
  }
  const waiting = existingLinks.some((link) => link.ownerId === actor.profileId
    && link.agentId === agentId
    && link.status === 'pending'
    && (link.listingIds || []).some((id) => ids.includes(id)));
  if (waiting) throw new PlanError('already-exists', 'You already have a waiting request to this agent for one of those properties.');
  return {
    id: newId,
    ownerId: actor.profileId,
    ownerUid: actor.uid,
    agentId,
    listingIds: ids,
    listingNames: Object.fromEntries(ids.map((id) => [id, (listingsById[id] && typeof listingsById[id].name === 'string' ? listingsById[id].name : '')])),
    status: 'pending',
    message: typeof message === 'string' ? message.trim() : '',
    requestedAt: now,
    respondedAt: null,
  };
}

/** The owner withdraws a request that is still waiting. Returns the fields to change. */
function planCancel({ actor, link, now }) {
  if (!link) throw new PlanError('not-found', 'That request no longer exists.');
  if (actor.role !== 'owner' || link.ownerId !== actor.profileId) {
    throw new PlanError('permission-denied', 'Only the owner who sent a request can cancel it.');
  }
  if (link.status !== 'pending') throw new PlanError('failed-precondition', 'Only a waiting request can be cancelled.');
  return { status: 'ended', respondedAt: now };
}

/**
 * The agent accepts or declines. Accepting also hands the owner's listings to the agent and ends any other
 * waiting requests from that owner that cover the same properties. Returns what to write.
 */
function planResponse({
  actor, link, accept, listingsById = {}, ownerLinks = [], now,
}) {
  if (!link) throw new PlanError('not-found', 'That request no longer exists.');
  if (!['agent', 'subagent'].includes(actor.role) || link.agentId !== actor.profileId) {
    throw new PlanError('permission-denied', 'Only the agent who was asked can answer this request.');
  }
  if (link.status !== 'pending') throw new PlanError('failed-precondition', 'This request has already been answered.');
  const linkUpdate = { status: accept ? 'active' : 'declined', respondedAt: now };
  if (!accept) return { linkUpdate, listingUpdates: [], endedLinkIds: [] };

  const ids = link.listingIds || [];
  if (!ids.every((id) => listingsById[id] && listingsById[id].ownerId === link.ownerId)) {
    throw new PlanError('failed-precondition', 'One of these properties is no longer available.');
  }
  return {
    linkUpdate,
    listingUpdates: ids.map((id) => ({ id, agentId: link.agentId })),
    endedLinkIds: ownerLinks
      .filter((other) => other.id !== link.id && other.status === 'pending' && (other.listingIds || []).some((id) => ids.includes(id)))
      .map((other) => other.id),
  };
}

module.exports = {
  PlanError, planRequest, planCancel, planResponse,
};
