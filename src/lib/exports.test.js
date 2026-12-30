import { describe, expect, it } from 'vitest';
import { buildFieldExport, buildGuestExport, buildOwnerExport } from './exports';

describe('data exports', () => {
  it('gives an owner only their own data, without guest-guide secrets', () => {
    const data = buildOwnerExport({
      owner: { id: 'O1', name: 'Ada' },
      listings: [{ id: 'L1', ownerId: 'O1', guestGuide: { wifiPassword: 'secret' } }, { id: 'L2', ownerId: 'O2' }],
      reservations: [{ id: 'R1', listing: 'L1' }, { id: 'R2', listing: 'L2' }],
      dayRules: [{ id: 'D1', listing: 'L1' }, { id: 'D2', listing: 'L2' }],
      partnerOffers: [{ id: 'P1', ownerId: 'O1' }, { id: 'P2', ownerId: 'O2' }],
      fieldLinks: [{ id: 'F1', principalRole: 'owner', principalId: 'O1' }, { id: 'F2', principalRole: 'agent', principalId: 'O1' }],
      agentReviews: [{ id: 'V1', ownerId: 'O1' }, { id: 'V2', ownerId: 'O2' }],
    });
    expect(data.listings).toEqual([{ id: 'L1', ownerId: 'O1' }]);
    expect(data.reservations.map((r) => r.id)).toEqual(['R1']);
    expect(data.dayRules.map((r) => r.id)).toEqual(['D1']);
    expect(data.partnerOffers.map((r) => r.id)).toEqual(['P1']);
    expect(data.fieldTeam.map((r) => r.id)).toEqual(['F1']);
    expect(data.agentReviewsWritten.map((r) => r.id)).toEqual(['V1']);
    expect(JSON.stringify(data)).not.toContain('secret');
  });

  it('gives a guest only their stays and notifications', () => {
    const data = buildGuestExport({
      guest: { id: 'G1', name: 'Sarah' },
      reservations: [{ id: 'R1', guest: 'G1', tasks: [1] }, { id: 'R2', guest: 'G2' }],
      notifications: [{ id: 'N1', recipientRole: 'client', recipientId: 'G1' }, { id: 'N2', recipientRole: 'client', recipientId: 'G2' }],
    });
    expect(data.stays).toEqual([{ id: 'R1', guest: 'G1' }]);
    expect(data.notifications.map((n) => n.id)).toEqual(['N1']);
  });

  it('gives a field worker their teams and notifications', () => {
    const data = buildFieldExport({
      staff: { id: 'F1', name: 'Bisi', role: 'Cleaner' },
      fieldLinks: [{ id: 'L1', staffId: 'F1' }, { id: 'L2', staffId: 'F2' }],
      notifications: [{ id: 'N1', recipientRole: 'field', recipientId: 'F1' }],
    });
    expect(data.teams.map((l) => l.id)).toEqual(['L1']);
    expect(data.worker).toEqual({ id: 'F1', name: 'Bisi', role: 'Cleaner', phone: '' });
  });
});
