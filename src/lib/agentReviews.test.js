import { describe, expect, it } from 'vitest';
import {
  isAgentReviewArray, removeReview, saveReply, saveReview, summarizeReviews,
} from './agentReviews';

const NOW = '2026-11-23T10:00:00.000Z';

describe('agent reviews', () => {
  it('adds one review per owner per agent and edits replace it', () => {
    const first = saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 4, text: ' Quick to respond ' }, NOW);
    expect(first.updated).toBe(false);
    expect(first.reviews[0]).toMatchObject({ agentId: 'A1', ownerId: 'O1', rating: 4, text: 'Quick to respond' });
    expect(isAgentReviewArray(first.reviews)).toBe(true);
    const edited = saveReview(first.reviews, { agentId: 'A1', ownerId: 'O1', rating: 5, text: 'Great' }, '2026-11-24T10:00:00.000Z');
    expect(edited.updated).toBe(true);
    expect(edited.reviews).toHaveLength(1);
    expect(edited.reviews[0]).toMatchObject({ rating: 5, text: 'Great', createdAt: NOW, updatedAt: '2026-11-24T10:00:00.000Z' });
    const other = saveReview(edited.reviews, { agentId: 'A1', ownerId: 'O2', rating: 3 }, NOW);
    expect(other.reviews).toHaveLength(2);
  });

  it('rejects bad ratings and over-long text', () => {
    expect(saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 0 }).error).toMatch(/1 to 5/);
    expect(saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 4.5 }).error).toMatch(/1 to 5/);
    expect(saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 5, text: 'x'.repeat(1001) }).error).toMatch(/1000/);
  });

  it('lets only the reviewed agent reply', () => {
    const { reviews } = saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 5 }, NOW);
    const id = reviews[0].id;
    expect(saveReply(reviews, id, 'A2', 'Thanks').error).toMatch(/only reply/);
    expect(saveReply(reviews, id, 'A1', '  ').error).toMatch(/Write a reply/);
    const replied = saveReply(reviews, id, 'A1', 'Thank you!', NOW);
    expect(replied.reviews[0].reply).toEqual({ text: 'Thank you!', at: NOW });
    expect(isAgentReviewArray(replied.reviews)).toBe(true);
  });

  it('lets only the author remove a review, and averages ratings per agent', () => {
    let list = saveReview([], { agentId: 'A1', ownerId: 'O1', rating: 5 }, NOW).reviews;
    list = saveReview(list, { agentId: 'A1', ownerId: 'O2', rating: 4 }, NOW).reviews;
    list = saveReview(list, { agentId: 'A2', ownerId: 'O1', rating: 1 }, NOW).reviews;
    expect(summarizeReviews(list, 'A1')).toEqual({ count: 2, average: 4.5 });
    expect(summarizeReviews(list, 'A9')).toEqual({ count: 0, average: null });
    expect(removeReview(list, list[0].id, 'O2')).toHaveLength(3);
    expect(removeReview(list, list[0].id, 'O1')).toHaveLength(2);
  });
});
