/**
 * Clariva Firestore collection names + document shapes (reference).
 *
 * users/{uid}
 *   { role: 'agent'|'owner'|'client'|'field'|'subagent',
 *     name, email, linkedOwnerId?, agentProfileId?, ownerProfileId?, guestProfileId?,
 *     assignedAgentUid?, assignedAgentProfileId?, createdAt }
 *
 * listings/{id}
 *   { name, type, rate, occ, ownerId, agentId, published, amenities[], guide?, createdAt }
 *
 * reservations/{id}
 *   { listingId, guestId, guestName?, agentId, ownerId,
 *     in, out, status, channel, paid, paidStatus, request, dateReserved,
 *     tasks[], clientAction?, createdAt }
 *
 * notices/{id}
 *   { ownerId, agentId, text, date, read }
 *
 * conversations/{id}
 *   { guestUid, guestId, agentUid, agentId, listingId?, guestName?, agentName?,
 *     messages: [{ id, sender: 'guest'|'agent', text, createdAt, status }],
 *     unreadAgent, unreadGuest, lastMessage, createdAt, updatedAt }
 *
 * fieldTasks/{id}
 *   { listingId, assigneeId, title, done, kind, accessCode?, due? }
 *
 * ownerTasks/{id}
 *   { ownerUid, ownerId, listingId?, listingName?, title, assigneeId?,
 *     assigneeUid?, assigneeName?, dueDate?, status, done, createdAt, updatedAt }
 *
 * taskNotifications/{id}
 *   { taskId, recipientUid, title, body, read, createdAt }
 *
 * ownerOnsiteThreads/{id}
 *   { ownerUid, ownerId, fieldUid, fieldId, listingId, listingName,
 *     ownerName, fieldName, messages[], unreadOwner, unreadField,
 *     createdAt, updatedAt }
 *
 * maintenanceBlocks/{id}
 *   { listingId, in, out, reason, actorRole, actorId, createdAt }
 *
 * subagents/{id}
 *   { linkedOwnerId, name, email?, role: 'Sub-agent', createdAt }
 */

export const COLLECTIONS = {
  users: 'users',
  listings: 'listings',
  reservations: 'reservations',
  notices: 'notices',
  conversations: 'conversations',
  fieldTasks: 'fieldTasks',
  ownerTasks: 'ownerTasks',
  taskNotifications: 'taskNotifications',
  ownerOnsiteThreads: 'ownerOnsiteThreads',
  maintenanceBlocks: 'maintenanceBlocks',
  subagents: 'subagents',
  publicProfiles: 'publicProfiles',
  notifications: 'notifications',
  clientNotifications: 'clientNotifications',
  reviews: 'reviews',
  reviewResponses: 'reviewResponses',
  agentReviews: 'agentReviews',
  auditHistory: 'auditHistory',
  userSettings: 'userSettings',
  dayRules: 'dayRules',
  agentLinks: 'agentLinks',
  invites: 'invites',
  fieldLinks: 'fieldLinks',
  partnerOffers: 'partnerOffers',
  sharedCatalogues: 'sharedCatalogues',
  scheduledMessages: 'scheduledMessages',
  subagentInvites: 'subagentInvites',
};
