import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [],
  result: { data: {} },
  failure: null,
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: (functions, name) => async (payload) => {
    mocks.calls.push([name, payload]);
    if (mocks.failure) throw mocks.failure;
    return mocks.result;
  },
}));
vi.mock('./firebase', () => ({
  auth: {}, db: {}, functions: {}, storage: {},
}));

import { cancelAgentLinkCloud, requestAgentManagementCloud, respondToAgentLinkCloud } from './firestoreApi';

describe('owner-agent link functions', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { data: { id: 'LINK1' } };
    mocks.failure = null;
  });

  it('asks the server to create a request with only the fields it needs', async () => {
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
      ['cancelAgentLink', { linkId: 'LINK1' }],
      ['respondToAgentLink', { linkId: 'LINK1', accept: true }],
      ['respondToAgentLink', { linkId: 'LINK1', accept: false }],
    ]);
  });

  it('returns an empty object when the server sends nothing back', async () => {
    mocks.result = {};
    expect(await cancelAgentLinkCloud('LINK1')).toEqual({});
  });

  it('passes the server’s message up so the screen can show it', async () => {
    mocks.failure = Object.assign(new Error('You already have a waiting request to this agent.'), { code: 'functions/already-exists' });
    await expect(requestAgentManagementCloud({ agentId: 'A1', listingIds: ['L1'] })).rejects.toThrow(/already have a waiting request/);
  });
});

describe('field-worker invite functions', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { data: { ok: true } };
    mocks.failure = null;
  });

  it('calls each function with only what it needs', async () => {
    const api = await import('./firestoreApi');
    await api.createFieldInviteCloud({ label: 'Ada', roleTitle: 'Cleaner', extra: 1 });
    await api.revokeFieldInviteCloud('INV1');
    await api.getFieldInviteCloud('token-value');
    await api.acceptFieldInviteCloud('token-value');
    await api.removeFieldLinkCloud('LINK1');
    expect(mocks.calls).toEqual([
      ['createFieldInvite', { label: 'Ada', roleTitle: 'Cleaner' }],
      ['revokeFieldInvite', { inviteId: 'INV1' }],
      ['getFieldInvite', { token: 'token-value' }],
      ['acceptFieldInvite', { token: 'token-value' }],
      ['removeFieldLink', { linkId: 'LINK1' }],
    ]);
  });

  it('passes the server’s message up', async () => {
    const api = await import('./firestoreApi');
    mocks.failure = new Error('This invite has already been used.');
    await expect(api.acceptFieldInviteCloud('token-value')).rejects.toThrow(/already been used/);
  });
});

describe('partner agent functions', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.result = { data: { ok: true } };
    mocks.failure = null;
  });

  it('calls each function with only what it needs', async () => {
    const api = await import('./firestoreApi');
    await api.requestPartnershipCloud('L1');
    await api.answerPartnershipCloud({ offerId: 'PO1', approve: true, maxMarkup: '15', extra: 1 });
    await api.setPartnerMarkupCloud({ offerId: 'PO1', percent: '10' });
    await api.changePartnershipCloud({ offerId: 'PO1', action: 'pause' });
    expect(mocks.calls).toEqual([
      ['requestPartnership', { listingId: 'L1' }],
      ['answerPartnership', { offerId: 'PO1', approve: true, maxMarkup: '15' }],
      ['setPartnerMarkup', { offerId: 'PO1', percent: '10' }],
      ['changePartnership', { offerId: 'PO1', action: 'pause' }],
    ]);
  });

  it('shows the server’s refusal', async () => {
    const api = await import('./firestoreApi');
    mocks.failure = new Error('The owner allows up to 15%.');
    await expect(api.setPartnerMarkupCloud({ offerId: 'PO1', percent: 20 })).rejects.toThrow(/allows up to 15%/);
  });
});
