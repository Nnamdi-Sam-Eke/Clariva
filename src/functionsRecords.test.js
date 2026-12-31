import { describe, expect, it } from 'vitest';
import records from '../functions/lib/records';
import { detectDeviceLabel, isIOSStandaloneNeeded } from './lib/pushNotifications';

const {
  buildAuditEntry,
  buildOneSignalPayload,
  diffListingFields,
  planAgentReview,
  planAgentReviewReply,
  planNotifications,
  planReviewResponse,
  planStayReview,
  resolveUserPrefs,
} = records;

const NOW = '2030-05-01T12:00:00.000Z';

describe('server notifications', () => {
  it('honors each recipient preference, skips actor, deduplicates unread keys, and keeps Stage 3 in-app only', () => {
    const created = planNotifications({
      category: 'bookings',
      title: 'New booking request',
      body: 'Garden Flat · May 10 to May 12',
      dedupeKey: 'res:R1',
      actor: { role: 'client', id: 'G1' },
      recipients: [
        { role: 'client', id: 'G1', view: 'client-booking' },
        { role: 'owner', id: 'O1', view: 'owner-reservations' },
        { role: 'agent', id: 'A1', view: 'reservations' },
        { role: 'agent', id: 'A2', view: 'reservations' },
        { role: 'owner', id: 'O1', view: 'owner-reservations' },
      ],
      prefsByRecipient: {
        'owner:O1': { bookings: true, email: true, mobile: true },
        'agent:A1': { bookings: false },
        'agent:A2': { bookings: true },
      },
      existingUnreadKeys: new Set(['agent:A2|res:R1']),
      now: NOW,
      makeId: (i) => `N${i}`,
    });

    expect(created).toEqual([
      {
        id: 'N0',
        recipientRole: 'owner',
        recipientId: 'O1',
        category: 'bookings',
        title: 'New booking request',
        body: 'Garden Flat · May 10 to May 12',
        view: 'owner-reservations',
        dedupeKey: 'res:R1',
        createdAt: NOW,
        readAt: null,
        deliver: { email: false, push: true },
      },
    ]);
  });

  it('respects mobile: false opt-out and resolves defaults cleanly', () => {
    const optedOut = planNotifications({
      category: 'messages',
      title: 'Ping',
      recipients: [{ role: 'agent', id: 'A1', view: 'inbox' }],
      prefsByRecipient: { 'agent:A1': { mobile: false } },
      now: NOW,
      makeId: (i) => `M${i}`,
    });
    expect(optedOut[0].deliver).toEqual({ email: false, push: false });

    expect(resolveUserPrefs({ 'agent:A1': { messages: false } }, 'subagent', 'A1')).toMatchObject({
      messages: false,
      bookings: true,
      desktop: true,
      email: false,
      mobile: true,
    });
  });

  it('builds OneSignal push payloads and formats device labels safely', () => {
    const payload = buildOneSignalPayload(
      'NT-1',
      { title: 'New booking', body: 'Lekki Flat', view: 'reservations', category: 'bookings' },
      { appId: 'app-123', externalUserId: 'uid-9', appUrl: 'https://clariva.app/' },
    );
    expect(payload).toEqual({
      app_id: 'app-123',
      target_channel: 'push',
      include_aliases: { external_id: ['uid-9'] },
      headings: { en: 'New booking' },
      contents: { en: 'Lekki Flat' },
      url: 'https://clariva.app/?view=reservations',
      data: { notificationId: 'NT-1', view: 'reservations', category: 'bookings' },
    });

    const noUrl = buildOneSignalPayload('NT-2', { title: 'Ping' }, { appId: 'app-123', externalUserId: 'uid-9' });
    expect(noUrl.url).toBeUndefined();
    expect(noUrl.contents).toEqual({ en: 'Ping' });

    expect(detectDeviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Safari/604.1')).toBe('iPhone Safari');
    expect(isIOSStandaloneNeeded({ userAgent: 'iPhone OS 17', isStandalone: false })).toBe(true);
    expect(isIOSStandaloneNeeded({ userAgent: 'iPhone OS 17', isStandalone: true })).toBe(false);
  });
});

describe('server stay & agent reviews', () => {
  const client = { role: 'client', profileId: 'G1' };
  const owner = { role: 'owner', profileId: 'O1' };
  const agent = { role: 'agent', profileId: 'A1' };
  const listing = { id: 'L1', ownerId: 'O1', agentId: 'A1', published: true };
  const completedStay = {
    id: 'R1', listingId: 'L1', guestId: 'G1', ownerId: 'O1', agentId: 'A1', status: 'confirmed', out: '2030-04-20',
  };

  it('only accepts one review per completed confirmed stay by that guest', () => {
    const result = planStayReview({
      actor: client, reservation: completedStay, listing, rating: 5, comment: '  Spotless!  ', today: '2030-05-01', now: NOW,
    });
    expect(result).toEqual({
      id: 'review-R1',
      data: {
        reservationId: 'R1',
        guest: 'G1',
        listing: 'L1',
        ownerId: 'O1',
        agentId: 'A1',
        published: true,
        rating: 5,
        comment: 'Spotless!',
        createdAt: NOW,
      },
    });
    expect(() => planStayReview({
      actor: client, reservation: { ...completedStay, out: '2030-05-02' }, listing, rating: 5, comment: 'Too early', today: '2030-05-01',
    })).toThrow(/completed/);
    expect(() => planStayReview({
      actor: client, reservation: completedStay, listing, existingReview: result.data, rating: 5, comment: 'Again', today: '2030-05-01',
    })).toThrow(/already/);
  });

  it('allows only one host response per stay review', () => {
    const review = { id: 'review-R1', listing: 'L1', guest: 'G1' };
    const response = planReviewResponse({
      actor: agent, review, listing, text: 'Thank you!', now: NOW,
    });
    expect(response.id).toBe('response-review-R1');
    expect(response.data).toMatchObject({ ownerId: 'O1', agentId: 'A1', published: true, text: 'Thank you!' });
    expect(() => planReviewResponse({
      actor: owner, review, listing, existingResponse: response.data, text: 'Second reply', now: NOW,
    })).toThrow(/already/);
  });

  it('enforces connection on owner agent reviews and allows only one agent reply', () => {
    expect(() => planAgentReview({ actor: owner, agentId: 'A1', connected: false, rating: 4, text: 'Good' }))
      .toThrow(/once they manage/);
    const created = planAgentReview({ actor: owner, agentId: 'A1', connected: true, rating: 4, text: 'Great', now: NOW });
    expect(created.id).toBe('agent-review-O1-A1');
    const reply = planAgentReviewReply({ actor: agent, review: created.data, text: 'Appreciate it!', now: NOW });
    expect(reply).toEqual({ reply: { text: 'Appreciate it!', at: NOW } });
    expect(() => planAgentReviewReply({ actor: agent, review: { ...created.data, reply: reply.reply }, text: 'Again', now: NOW }))
      .toThrow(/already/);
  });
});

describe('audit history helpers', () => {
  it('builds immutable audit entries and diffs listing edits', () => {
    expect(buildAuditEntry({
      actorRole: 'subagent', actorId: 'A1', entityType: 'listing', entityId: 'L1', listingId: 'L1', ownerId: 'O1', agentId: 'A1', action: 'listing-updated', details: 'Updated rate', now: NOW,
    })).toEqual({
      actorRole: 'agent',
      actorId: 'A1',
      entityType: 'listing',
      entityId: 'L1',
      listingId: 'L1',
      ownerId: 'O1',
      agentId: 'A1',
      action: 'listing-updated',
      details: 'Updated rate',
      createdAt: NOW,
    });
    expect(diffListingFields(
      { name: 'Flat A', rate: 50000, photos: [] },
      { name: 'Flat B', rate: 65000, photos: [{ src: 'x' }] },
    )).toEqual(['name', 'nightly rate', 'photos']);
  });
});
