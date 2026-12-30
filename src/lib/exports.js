/** Downloadable copies of a person's own data. Guest-guide details (wifi passwords, access notes) are never included. */

const withoutGuide = ({ guestGuide, ...rest }) => rest;

export function buildOwnerExport({
  owner, listings, reservations, dayRules, partnerOffers, fieldLinks, agentReviews, now = new Date().toISOString(),
}) {
  const mine = listings.filter((listing) => listing.ownerId === owner.id);
  const ids = new Set(mine.map((listing) => listing.id));
  return {
    exportedAt: now,
    owner: { id: owner.id, name: owner.name },
    listings: mine.map(withoutGuide),
    reservations: reservations.filter((item) => ids.has(item.listing)),
    dayRules: dayRules.filter((rule) => ids.has(rule.listing)),
    partnerOffers: partnerOffers.filter((offer) => offer.ownerId === owner.id),
    fieldTeam: fieldLinks.filter((link) => link.principalRole === 'owner' && link.principalId === owner.id),
    agentReviewsWritten: agentReviews.filter((review) => review.ownerId === owner.id),
  };
}

export function buildGuestExport({
  guest, reservations, notifications = [], now = new Date().toISOString(),
}) {
  return {
    exportedAt: now,
    guest: { id: guest.id, name: guest.name },
    stays: reservations.filter((item) => item.guest === guest.id).map(({ tasks, ...rest }) => rest),
    notifications: notifications.filter((item) => item.recipientRole === 'client' && item.recipientId === guest.id),
  };
}

export function buildFieldExport({
  staff, fieldLinks, notifications = [], now = new Date().toISOString(),
}) {
  return {
    exportedAt: now,
    worker: { id: staff.id, name: staff.name, role: staff.role || '', phone: staff.phone || '' },
    teams: fieldLinks.filter((link) => link.staffId === staff.id),
    notifications: notifications.filter((item) => item.recipientRole === 'field' && item.recipientId === staff.id),
  };
}
