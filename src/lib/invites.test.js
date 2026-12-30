import { describe, expect, it } from 'vitest';
import {
  acceptInvite, createInvite, inviteState, inviteUrl, isFieldLinkArray, isInviteArray, listingsForLink,
} from './invites';

const NOW = '2026-11-23T10:00:00.000Z';
const make = () => createInvite({ inviterRole: 'owner', inviterId: 'O1', label: ' Ade ', roleTitle: 'Cleaner' }, NOW);

describe('field-worker invites', () => {
  it('creates a single-use, 14-day, unguessable invite', () => {
    const a = make();
    const b = make();
    expect(isInviteArray([a])).toBe(true);
    expect(a.token).toHaveLength(24);
    expect(a.token).not.toBe(b.token);
    expect(a).toMatchObject({ status: 'pending', label: 'Ade', roleTitle: 'Cleaner', expiresAt: '2026-12-07T10:00:00.000Z' });
    expect(inviteState(a, '2026-12-01T00:00:00.000Z')).toBe('pending');
    expect(inviteState(a, '2026-12-07T10:00:00.000Z')).toBe('expired');
    expect(inviteState({ ...a, status: 'revoked' }, NOW)).toBe('revoked');
    expect(inviteUrl('abc', { origin: 'https://x.app', pathname: '/' })).toBe('https://x.app/?invite=abc');
  });

  it('lets a new person join: creates a profile and links them to the inviter', () => {
    const invite = make();
    const result = acceptInvite({ invite, mode: 'new', person: { name: 'Bisi Ade', phone: '+234 801 000 0000' } }, NOW);
    expect(result.invite).toMatchObject({ status: 'accepted', acceptedBy: result.staffId });
    expect(result.staff).toMatchObject({ name: 'Bisi Ade', role: 'Cleaner', phone: '+234 801 000 0000' });
    expect(result.link).toMatchObject({ principalRole: 'owner', principalId: 'O1', staffId: result.staffId });
    expect(isFieldLinkArray([result.link])).toBe(true);
  });

  it('lets an existing worker join a second owner without a duplicate link', () => {
    const first = acceptInvite({ invite: make(), mode: 'existing', staffId: 'F1', allStaff: [{ id: 'F1' }] }, NOW);
    expect(first.staff).toBeNull();
    expect(first.link).toMatchObject({ staffId: 'F1', principalId: 'O1' });
    const again = acceptInvite({ invite: make(), mode: 'existing', staffId: 'F1', allStaff: [{ id: 'F1' }], links: [first.link] }, NOW);
    expect(again.isNewLink).toBe(false);
    const other = acceptInvite({ invite: createInvite({ inviterRole: 'owner', inviterId: 'O2' }, NOW), mode: 'existing', staffId: 'F1', allStaff: [{ id: 'F1' }], links: [first.link] }, NOW);
    expect(other.isNewLink).toBe(true);
  });

  it('rejects used, cancelled and expired invites, and bad input', () => {
    const invite = make();
    expect(acceptInvite({ invite: { ...invite, status: 'accepted' }, mode: 'new', person: { name: 'Bisi' } }, NOW).error).toMatch(/already been used/);
    expect(acceptInvite({ invite: { ...invite, status: 'revoked' }, mode: 'new', person: { name: 'Bisi' } }, NOW).error).toMatch(/cancelled/);
    expect(acceptInvite({ invite, mode: 'new', person: { name: 'Bisi' } }, '2027-01-01T00:00:00.000Z').error).toMatch(/expired/);
    expect(acceptInvite({ invite, mode: 'new', person: { name: 'B' } }, NOW).error).toBe('Enter your name.');
    expect(acceptInvite({ invite, mode: 'new', person: { name: 'Bisi', phone: 'abc' } }, NOW).error).toMatch(/valid phone/);
    expect(acceptInvite({ invite, mode: 'existing', staffId: 'nope', allStaff: [] }, NOW).error).toBe('Choose your field account.');
  });

  it('shows a worker only the inviter’s own properties', () => {
    const listings = [
      { id: 'L1', ownerId: 'O1', agentId: 'A1' },
      { id: 'L2', ownerId: 'O2', agentId: 'A1' },
      { id: 'L9', ownerId: null, agentId: 'A1' },
    ];
    expect(listingsForLink({ principalRole: 'owner', principalId: 'O1' }, listings).map((l) => l.id)).toEqual(['L1']);
    expect(listingsForLink({ principalRole: 'agent', principalId: 'A1' }, listings).map((l) => l.id)).toEqual(['L9']);
  });
});

import { releaseJobs } from './invites';

describe('releasing jobs when a worker leaves', () => {
  it('unassigns only that team’s jobs for that worker', () => {
    const reservations = [
      { id: 'R1', listing: 'L1', tasks: [{ t: 'Clean', assignee: 'F1' }, { t: 'Key', assignee: 'F2' }] },
      { id: 'R2', listing: 'L2', tasks: [{ t: 'Clean', assignee: 'F1' }] },
    ];
    const ownerTasks = [
      { id: 'T1', listingId: 'L1', assigneeId: 'F1', assigneeName: 'Bisi' },
      { id: 'T2', listingId: 'L2', assigneeId: 'F1', assigneeName: 'Bisi' },
    ];
    const result = releaseJobs({ reservations, ownerTasks }, 'F1', ['L1']);
    expect(result.released).toBe(2);
    expect(result.reservations[0].tasks).toEqual([{ t: 'Clean', assignee: undefined }, { t: 'Key', assignee: 'F2' }]);
    expect(result.reservations[1]).toBe(reservations[1]);
    expect(result.ownerTasks[0]).toMatchObject({ assigneeId: null, assigneeName: null });
    expect(result.ownerTasks[1]).toBe(ownerTasks[1]);
  });
});
