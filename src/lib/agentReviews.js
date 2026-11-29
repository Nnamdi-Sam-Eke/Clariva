/**
 * Owners review the agents who manage their homes. One review per owner per agent (editing replaces
 * it), and the agent may answer each review once, publicly. Pure functions so the rules can move to
 * Cloud Functions unchanged.
 */

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isAgentReviewArray = (value) => Array.isArray(value) && value.every((review) => (
  isObject(review)
  && typeof review.id === 'string' && typeof review.agentId === 'string' && typeof review.ownerId === 'string'
  && Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5
  && typeof review.createdAt === 'string'
  && (review.text === undefined || typeof review.text === 'string')
  && (review.reply === undefined || (isObject(review.reply) && typeof review.reply.text === 'string'))
));

export const MAX_REVIEW_TEXT = 1000;
export const MAX_REPLY_TEXT = 600;

/** Adds or replaces the owner's review of an agent. Returns { reviews } or { error }. */
export function saveReview(reviews, { agentId, ownerId, rating, text = '' }, now = new Date().toISOString()) {
  const stars = Number(rating);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { error: 'Choose a rating from 1 to 5 stars.' };
  const body = String(text).trim();
  if (body.length > MAX_REVIEW_TEXT) return { error: `Reviews can be up to ${MAX_REVIEW_TEXT} characters.` };
  const existing = reviews.find((review) => review.agentId === agentId && review.ownerId === ownerId);
  if (existing) {
    const next = reviews.map((review) => (review.id === existing.id
      ? { ...review, rating: stars, text: body, updatedAt: now }
      : review));
    return { reviews: next, updated: true };
  }
  const review = {
    id: `AR-${(Date.parse(now) || Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    agentId, ownerId, rating: stars, text: body, createdAt: now,
  };
  return { reviews: [...reviews, review], updated: false };
}

/** Only the reviewed agent may answer, and only their own reviews. */
export function saveReply(reviews, reviewId, agentId, text, now = new Date().toISOString()) {
  const review = reviews.find((item) => item.id === reviewId);
  if (!review || review.agentId !== agentId) return { error: 'You can only reply to reviews of you.' };
  const body = String(text).trim();
  if (!body) return { error: 'Write a reply first.' };
  if (body.length > MAX_REPLY_TEXT) return { error: `Replies can be up to ${MAX_REPLY_TEXT} characters.` };
  return { reviews: reviews.map((item) => (item.id === reviewId ? { ...item, reply: { text: body, at: now } } : item)) };
}

export function removeReview(reviews, reviewId, ownerId) {
  return reviews.filter((review) => !(review.id === reviewId && review.ownerId === ownerId));
}

export function summarizeReviews(reviews, agentId) {
  const mine = reviews.filter((review) => review.agentId === agentId);
  if (!mine.length) return { count: 0, average: null };
  const average = mine.reduce((sum, review) => sum + review.rating, 0) / mine.length;
  return { count: mine.length, average: Number(average.toFixed(1)) };
}
