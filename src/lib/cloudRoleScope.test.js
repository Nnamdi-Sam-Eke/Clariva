import { describe, expect, it } from 'vitest';
import { resolveCloudQueryScope, resolveOwnerSubagent } from './cloudRoleScope';

describe('resolveCloudQueryScope', () => {
  it('keeps Firestore queries scoped to owner role when a signed-in owner operates as sub-agent', () => {
    const result = resolveCloudQueryScope({
      cloudWorkspaceEnabled: true,
      signedInRole: 'owner',
      signedInOwnerProfileId: 'owner-123',
      currentRole: 'agent',
      cloudProfileId: 'uid-abc',
    });
    expect(result).toEqual({
      isOwnerSessionInSubagentMode: true,
      dataRole: 'owner',
      dataProfileId: 'owner-123',
    });
  });

  it('uses active UI role and profileId in demo mode or for normal agent/owner/client/field sessions', () => {
    expect(resolveCloudQueryScope({
      cloudWorkspaceEnabled: false,
      signedInRole: 'owner',
      signedInOwnerProfileId: 'owner-123',
      currentRole: 'agent',
      cloudProfileId: 'SA-O1-1',
    })).toEqual({
      isOwnerSessionInSubagentMode: false,
      dataRole: 'agent',
      dataProfileId: 'SA-O1-1',
    });

    expect(resolveCloudQueryScope({
      cloudWorkspaceEnabled: true,
      signedInRole: 'agent',
      signedInOwnerProfileId: '',
      currentRole: 'agent',
      cloudProfileId: 'agent-456',
    })).toEqual({
      isOwnerSessionInSubagentMode: false,
      dataRole: 'agent',
      dataProfileId: 'agent-456',
    });
  });
});

describe('resolveOwnerSubagent', () => {
  it('returns the latest updated sub-agent linked to the owner', () => {
    const list = [
      { id: 'SA-1', linkedOwnerId: 'O1', name: 'Old', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'SA-2', linkedOwnerId: 'O2', name: 'Other', createdAt: '2026-05-01T00:00:00.000Z' },
      { id: 'SA-3', linkedOwnerId: 'O1', name: 'New', createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z' },
    ];
    expect(resolveOwnerSubagent(list, 'O1')?.id).toBe('SA-3');
    expect(resolveOwnerSubagent(list, 'O3')).toBeNull();
  });
});
