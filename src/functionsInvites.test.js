import { describe, expect, it } from 'vitest';
import invites from '../functions/lib/invites';

const {
  FIELD_RESERVATION_FIELDS, homesFor, inviteState, planAcceptInvite, planFieldWorkspace, planCreateInvite, planGetInvite, planRelease, planRemoveLink, planRevokeInvite,
} = invites;

const owner = { uid: 'owner-uid', role: 'owner', profileId: 'owner-1' };
const agent = { uid: 'agent-uid', role: 'agent', profileId: 'agent-1' };
const worker = { uid: 'worker-uid', role: 'field', profileId: 'worker-1' };
const NOW = '2030-01-01T10:00:00.000Z';
const TOKEN = 'abcdefghijklmnopqrstuvwx';
const code = (fn) => { try { fn(); return null; } catch (error) { expect(error.constructor.name).toBe('PlanError'); return error.code; } };

const invite = (overrides = {}) => ({
  id: 'INV1', token: TOKEN, kind: 'field', inviterRole: 'owner', inviterId: 'owner-1', inviterUid: 'owner-uid', label: 'Cleaner', roleTitle: 'Cleaner', status: 'pending', createdAt: NOW, expiresAt: '2030-01-15T10:00:00.000Z', ...overrides,
});

describe('planCreateInvite', () => {
  it('makes a single-use invite that lasts 14 days', () => {
    expect(planCreateInvite({
      actor: owner, label: '  Ada  ', roleTitle: ' Cleaner ', token: TOKEN, now: NOW,
    })).toEqual({
      token: TOKEN, kind: 'field', inviterRole: 'owner', inviterId: 'owner-1', inviterUid: 'owner-uid', label: 'Ada', roleTitle: 'Cleaner', status: 'pending', createdAt: NOW, expiresAt: '2030-01-15T10:00:00.000Z',
    });
    expect(planCreateInvite({ actor: agent, token: TOKEN, now: NOW })).toMatchObject({ inviterRole: 'agent', roleTitle: 'Field worker', label: '' });
  });

  it('is only for owners and agents, with sensible text', () => {
    expect(code(() => planCreateInvite({ actor: worker, token: TOKEN, now: NOW }))).toBe('permission-denied');
    expect(code(() => planCreateInvite({ actor: { ...owner, role: 'client' }, token: TOKEN, now: NOW }))).toBe('permission-denied');
    expect(code(() => planCreateInvite({ actor: owner, token: 'short', now: NOW }))).toBe('internal');
    expect(code(() => planCreateInvite({ actor: owner, label: 5, token: TOKEN, now: NOW }))).toBe('invalid-argument');
    expect(code(() => planCreateInvite({ actor: owner, roleTitle: {}, token: TOKEN, now: NOW }))).toBe('invalid-argument');
    expect(planCreateInvite({ actor: owner, label: 'x'.repeat(200), roleTitle: 'y'.repeat(200), token: TOKEN, now: NOW })).toMatchObject({ label: 'x'.repeat(80), roleTitle: 'y'.repeat(60) });
  });
});

describe('inviteState and planGetInvite', () => {
  it('knows when an invite has expired', () => {
    expect(inviteState(invite(), NOW)).toBe('pending');
    expect(inviteState(invite(), '2030-01-15T10:00:00.000Z')).toBe('expired');
    expect(inviteState(invite({ status: 'accepted' }), NOW)).toBe('accepted');
  });

  it('shows someone opening the link only what they need, never ids', () => {
    const view = planGetInvite({ invite: invite(), inviterName: 'Ada Owner', now: NOW });
    expect(view).toEqual({
      state: 'pending', inviterName: 'Ada Owner', inviterRole: 'owner', label: 'Cleaner', roleTitle: 'Cleaner',
    });
    expect(JSON.stringify(view)).not.toMatch(/owner-1|owner-uid|abcdefgh/);
    expect(planGetInvite({ invite: invite({ status: 'revoked' }), inviterName: '', now: NOW })).toMatchObject({ state: 'revoked', inviterName: 'Your host' });
    expect(code(() => planGetInvite({ invite: null, now: NOW }))).toBe('not-found');
  });
});

describe('planAcceptInvite', () => {
  const accept = (overrides = {}) => planAcceptInvite({
    actor: worker, emailVerified: true, invite: invite(), staffName: 'Bola Cleaner', inviterName: 'Ada Owner', existingLink: null, now: NOW, ...overrides,
  });

  it('links a verified field worker to whoever invited them', () => {
    expect(accept()).toEqual({
      isNewLink: true,
      inviteUpdate: { status: 'accepted', acceptedBy: 'worker-1', acceptedUid: 'worker-uid', acceptedAt: NOW },
      link: {
        principalRole: 'owner', principalId: 'owner-1', principalUid: 'owner-uid', principalName: 'Ada Owner', staffId: 'worker-1', staffUid: 'worker-uid', staffName: 'Bola Cleaner', inviteId: 'INV1', createdAt: NOW,
      },
    });
  });

  it('does not add a second link for a team they are already on, but still uses up the invite', () => {
    const result = accept({ existingLink: { id: 'x' } });
    expect(result.link).toBeNull();
    expect(result.isNewLink).toBe(false);
    expect(result.inviteUpdate.status).toBe('accepted');
  });

  it('refuses anyone but a verified on-site worker, and any invite that is not waiting', () => {
    expect(code(() => accept({ invite: null }))).toBe('not-found');
    expect(code(() => accept({ actor: owner }))).toBe('permission-denied');
    expect(code(() => accept({ actor: agent }))).toBe('permission-denied');
    expect(code(() => accept({ emailVerified: false }))).toBe('failed-precondition');
    expect(code(() => accept({ emailVerified: undefined }))).toBe('failed-precondition');
    expect(code(() => accept({ invite: invite({ status: 'accepted' }) }))).toBe('failed-precondition');
    expect(code(() => accept({ invite: invite({ status: 'revoked' }) }))).toBe('failed-precondition');
    expect(code(() => accept({ now: '2031-01-01T00:00:00.000Z' }))).toBe('failed-precondition');
    try { accept({ invite: invite({ status: 'revoked' }) }); } catch (error) { expect(error.message).toMatch(/cancelled/); }
    try { accept({ now: '2031-01-01T00:00:00.000Z' }); } catch (error) { expect(error.message).toMatch(/expired/); }
  });

  it('falls back to a plain name', () => {
    expect(accept({ staffName: '' }).link.staffName).toBe('Field worker');
  });
});

describe('planRevokeInvite', () => {
  it('lets the sender cancel a waiting invite', () => {
    expect(planRevokeInvite({ actor: owner, invite: invite() })).toEqual({ status: 'revoked' });
  });
  it('refuses others and invites that are not waiting', () => {
    expect(code(() => planRevokeInvite({ actor: owner, invite: null }))).toBe('not-found');
    expect(code(() => planRevokeInvite({ actor: agent, invite: invite() }))).toBe('permission-denied');
    expect(code(() => planRevokeInvite({ actor: { ...owner, profileId: 'owner-2' }, invite: invite() }))).toBe('permission-denied');
    expect(code(() => planRevokeInvite({ actor: worker, invite: invite() }))).toBe('permission-denied');
    expect(code(() => planRevokeInvite({ actor: owner, invite: invite({ status: 'accepted' }) }))).toBe('failed-precondition');
  });
});

describe('planRemoveLink', () => {
  const link = { principalRole: 'owner', principalId: 'owner-1', staffId: 'worker-1' };
  it('lets the team’s owner or agent remove a worker, and the worker leave', () => {
    expect(planRemoveLink({ actor: owner, link })).toEqual({ by: 'principal' });
    expect(planRemoveLink({ actor: agent, link: { ...link, principalRole: 'agent', principalId: 'agent-1' } })).toEqual({ by: 'principal' });
    expect(planRemoveLink({ actor: worker, link })).toEqual({ by: 'staff' });
  });
  it('refuses everyone else', () => {
    expect(code(() => planRemoveLink({ actor: owner, link: null }))).toBe('not-found');
    expect(code(() => planRemoveLink({ actor: { ...owner, profileId: 'owner-2' }, link }))).toBe('permission-denied');
    expect(code(() => planRemoveLink({ actor: agent, link }))).toBe('permission-denied');
    expect(code(() => planRemoveLink({ actor: { ...worker, profileId: 'worker-2' }, link }))).toBe('permission-denied');
  });
});

describe('homesFor and planRelease', () => {
  const listings = [
    { id: 'L1', ownerId: 'owner-1', agentId: 'agent-1' },
    { id: 'L2', ownerId: 'owner-2', agentId: 'agent-1' },
    { id: 'L3', ownerId: '', agentId: 'agent-1' },
    { id: 'L4', agentId: 'agent-1' },
  ];
  it('uses an owner’s own properties, and an agent’s own (no owner) ones', () => {
    expect(homesFor({ principalRole: 'owner', principalId: 'owner-1' }, listings)).toEqual(['L1']);
    expect(homesFor({ principalRole: 'agent', principalId: 'agent-1' }, listings)).toEqual(['L3', 'L4']);
  });

  it('returns only this team’s jobs for the worker to unassigned', () => {
    const result = planRelease({
      staffId: 'worker-1',
      homeIds: ['L1'],
      tasks: [
        { id: 'T1', listingId: 'L1', assigneeId: 'worker-1' },
        { id: 'T2', listingId: 'L2', assigneeId: 'worker-1' }, // another team's home
        { id: 'T3', listingId: 'L1', assigneeId: 'worker-9' },
      ],
      reservations: [
        { id: 'R1', listing: 'L1', tasks: [{ t: 'Clean', assignee: 'worker-1' }, { t: 'Key', assignee: 'worker-9' }, { t: 'Open' }] },
        { id: 'R2', listing: 'L2', tasks: [{ t: 'Clean', assignee: 'worker-1' }] },
        { id: 'R3', listing: 'L1', tasks: [{ t: 'Clean' }] },
        { id: 'R4', listingId: 'L1', tasks: [{ t: 'Clean', assignee: 'worker-1' }] },
        { id: 'R5', listingId: 'L2', tasks: [{ t: 'Clean', assignee: 'worker-1' }] },
      ],
    });
    expect(result.released).toBe(3);
    expect(result.taskUpdates).toEqual([{ id: 'T1', change: { assigneeId: null, assigneeUid: null, assigneeName: null } }]);
    expect(result.reservationUpdates).toEqual([
      { id: 'R1', tasks: [{ t: 'Clean' }, { t: 'Key', assignee: 'worker-9' }, { t: 'Open' }] },
      { id: 'R4', tasks: [{ t: 'Clean' }] },
    ]);
    expect(planRelease({ staffId: 'w', homeIds: [] })).toEqual({ taskUpdates: [], reservationUpdates: [], released: 0 });
  });
});

describe('planFieldWorkspace', () => {
  const listingsByPrincipal = {
    'owner:owner-1': [{ id: 'L1', ownerId: 'owner-1', name: 'Garden Flat' }, { id: 'L2', ownerId: 'owner-1', name: 'Lekki Loft' }],
    'agent:agent-1': [{ id: 'L3', agentId: 'agent-1', name: 'Agent Home' }, { id: 'L4', ownerId: 'owner-9', agentId: 'agent-1', name: 'Managed For Someone' }],
    'owner:owner-2': [{ id: 'L9', ownerId: 'owner-2', name: 'Not My Team' }],
  };
  const stay = (id, listingId, extra = {}) => ({
    id, listingId, in: '2030-01-01', out: '2030-01-03', status: 'confirmed', tasks: [{ t: 'Clean' }], guestName: 'Sarah', guestId: 'G1', guestEmail: 's@x.com', paid: 120000, request: 'late check-in', ownerId: 'owner-1', agentId: 'agent-1', ...extra,
  });

  it('gives a worker the homes of the teams they are on, and nothing of other teams', () => {
    const links = [{ principalRole: 'owner', principalId: 'owner-1' }, { principalRole: 'agent', principalId: 'agent-1' }];
    const { listings } = planFieldWorkspace({ links, listingsByPrincipal });
    expect(listings.map((listing) => listing.id).sort()).toEqual(['L1', 'L2', 'L3']);
    expect(planFieldWorkspace({ links: [], listingsByPrincipal }).listings).toEqual([]);
  });

  it('returns only the stays on those homes, with only the fields the jobs need', () => {
    const links = [{ principalRole: 'owner', principalId: 'owner-1' }];
    const { reservations } = planFieldWorkspace({
      links, listingsByPrincipal, reservations: [stay('R1', 'L1'), stay('R2', 'L9'), stay('R3', 'L2', { guestName: undefined })],
    });
    expect(reservations.map((entry) => entry.id)).toEqual(['R1', 'R3']);
    expect(Object.keys(reservations[0]).sort()).toEqual(['guestName', 'id', 'in', 'listingId', 'out', 'status', 'tasks']);
    const text = JSON.stringify(reservations);
    expect(text).not.toMatch(/G1|s@x.com|120000|late check-in|owner-1|agent-1/);
    expect(FIELD_RESERVATION_FIELDS).not.toContain('guestId');
    expect(FIELD_RESERVATION_FIELDS).not.toContain('paid');
  });

  it('does not repeat a home that two teams share', () => {
    const links = [{ principalRole: 'owner', principalId: 'owner-1' }, { principalRole: 'owner', principalId: 'owner-1' }];
    expect(planFieldWorkspace({ links, listingsByPrincipal }).listings).toHaveLength(2);
  });
});
