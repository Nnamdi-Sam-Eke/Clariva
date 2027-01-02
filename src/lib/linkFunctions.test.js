import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [],
  result: {},
  failure: null,
}));

function makeDirect(name) {
  return vi.fn(async (payload) => {
    mocks.calls.push([name, payload]);
    if (mocks.failure) throw mocks.failure;
    return mocks.result;
  });
}

vi.mock('./sparkDirectApi', () => ({
  requestAgentManagementDirect: makeDirect('requestAgentManagement'),
  cancelAgentLinkDirect: makeDirect('cancelAgentLink'),
  respondToAgentLinkDirect: vi.fn(async (linkId, accept) => {
    mocks.calls.push(['respondToAgentLink', { linkId, accept }]);
    if (mocks.failure) throw mocks.failure;
    return mocks.result;
  }),
  createFieldInviteDirect: makeDirect('createFieldInvite'),
  revokeFieldInviteDirect: makeDirect('revokeFieldInvite'),
  getFieldInviteDirect: makeDirect('getFieldInvite'),
  acceptFieldInviteDirect: makeDirect('acceptFieldInvite'),
  removeFieldLinkDirect: makeDirect('removeFieldLink'),
  requestPartnershipDirect: makeDirect('requestPartnership'),
  answerPartnershipDirect: makeDirect('answerPartnership'),
  setPartnerMarkupDirect: makeDirect('setPartnerMarkup'),
  changePartnershipDirect: makeDirect('changePartnership'),
  createReservationDirect: makeDirect('createReservation'),
  updateReservationDirect: makeDirect('updateReservation'),
  decideReservationDirect: makeDirect('decideReservation'),
  getListingCalendarsDirect: makeDirect('getListingCalendars'),
  saveDayRulesDirect: makeDirect('saveDayRules'),
  saveMaintenanceBlocksDirect: makeDirect('saveMaintenanceBlocks'),
  submitStayReviewDirect: makeDirect('submitStayReview'),
  submitReviewResponseDirect: makeDirect('submitReviewResponse'),
  saveAgentReviewDirect: makeDirect('saveAgentReview'),
  deleteAgentReviewDirect: makeDirect('deleteAgentReview'),
  replyToAgentReviewDirect: makeDirect('replyToAgentReview'),
  saveScheduledMessageDirect: makeDirect('saveScheduledMessage'),
  deleteScheduledMessageDirect: makeDirect('deleteScheduledMessage'),
  deliverScheduledMessageDirect: makeDirect('deliverScheduledMessage'),
  getFieldWorkspaceDirect: makeDirect('getFieldWorkspace'),
  deleteMyAccountDirect: makeDirect('deleteMyAccount'),
  createSubagentInviteDirect: makeDirect('createSubagentInvite'),
  getSubagentInviteDirect: makeDirect('getSubagentInvite'),
  acceptSubagentInviteDirect: makeDirect('acceptSubagentInvite'),
  listSubagentInvitesForOwnerDirect: makeDirect('listSubagentInvitesForOwner'),
}));
vi.mock('./firebase', () => ({
  auth: {}, db: {},
}));

import { cancelAgentLinkCloud, requestAgentManagementCloud, respondToAgentLinkCloud } from './firestoreApi';

describe('owner-agent link direct Firestore API', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { id: 'LINK1' };
    mocks.failure = null;
  });

  it('creates a management request with only the fields it needs', async () => {
    const result = await requestAgentManagementCloud({
      agentId: 'A1', listingIds: ['L1', 'L2'], message: 'Hi', ignored: 'nope',
    });
    expect(mocks.calls).toEqual([['requestAgentManagement', { agentId: 'A1', listingIds: ['L1', 'L2'], message: 'Hi' }]]);
    expect(result).toEqual({ id: 'LINK1' });
  });

  it('cancels and answers a request by id', async () => {
    await cancelAgentLinkCloud('LINK1');
    await respondToAgentLinkCloud('LINK1', true);
    await respondToAgentLinkCloud('LINK1', false);
    expect(mocks.calls).toEqual([
      ['cancelAgentLink', 'LINK1'],
      ['respondToAgentLink', { linkId: 'LINK1', accept: true }],
      ['respondToAgentLink', { linkId: 'LINK1', accept: false }],
    ]);
  });

  it('passes validation errors up so the screen can show them', async () => {
    mocks.failure = new Error('You already have a waiting request to this agent.');
    await expect(requestAgentManagementCloud({ agentId: 'A1', listingIds: ['L1'] })).rejects.toThrow(/already have a waiting request/);
  });
});

describe('field-worker invite direct Firestore API', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { ok: true };
    mocks.failure = null;
  });

  it('calls each direct helper with only what it needs', async () => {
    const api = await import('./firestoreApi');
    await api.createFieldInviteCloud({ label: 'Ada', roleTitle: 'Cleaner', extra: 1 });
    await api.revokeFieldInviteCloud('INV1');
    await api.getFieldInviteCloud('token-value');
    await api.acceptFieldInviteCloud('token-value');
    await api.removeFieldLinkCloud('LINK1');
    expect(mocks.calls).toEqual([
      ['createFieldInvite', { label: 'Ada', roleTitle: 'Cleaner' }],
      ['revokeFieldInvite', 'INV1'],
      ['getFieldInvite', 'token-value'],
      ['acceptFieldInvite', 'token-value'],
      ['removeFieldLink', 'LINK1'],
    ]);
  });

  it('passes refusal errors up', async () => {
    const api = await import('./firestoreApi');
    mocks.failure = new Error('This invite has already been used.');
    await expect(api.acceptFieldInviteCloud('token-value')).rejects.toThrow(/already been used/);
  });
});

describe('partner agent direct Firestore API', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { ok: true };
    mocks.failure = null;
  });

  it('calls each direct helper with only what it needs', async () => {
    const api = await import('./firestoreApi');
    await api.requestPartnershipCloud('L1');
    await api.answerPartnershipCloud({ offerId: 'PO1', approve: true, maxMarkup: '15', extra: 1 });
    await api.setPartnerMarkupCloud({ offerId: 'PO1', percent: '10' });
    await api.changePartnershipCloud({ offerId: 'PO1', action: 'pause' });
    expect(mocks.calls).toEqual([
      ['requestPartnership', 'L1'],
      ['answerPartnership', { offerId: 'PO1', approve: true, maxMarkup: '15' }],
      ['setPartnerMarkup', { offerId: 'PO1', percent: '10' }],
      ['changePartnership', { offerId: 'PO1', action: 'pause' }],
    ]);
  });

  it('shows markup refusals', async () => {
    const api = await import('./firestoreApi');
    mocks.failure = new Error('The owner allows up to 15%.');
    await expect(api.setPartnerMarkupCloud({ offerId: 'PO1', percent: 20 })).rejects.toThrow(/allows up to 15%/);
  });
});

