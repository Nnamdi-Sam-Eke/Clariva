export function resolveCloudQueryScope({
  cloudWorkspaceEnabled = false,
  signedInRole = '',
  signedInOwnerProfileId = '',
  currentRole = '',
  cloudProfileId = '',
}) {
  // Firestore rules enforce the signed-in user's persisted account role (`users/{uid}.role`).
  // When a signed-in owner operates as their own sub-agent, UI switches to agent tools while
  // cloud queries stay scoped to the owner's role and ownerProfileId.
  const isOwnerSessionInSubagentMode = Boolean(
    cloudWorkspaceEnabled
    && signedInRole === 'owner'
    && currentRole === 'agent'
    && signedInOwnerProfileId,
  );
  return {
    isOwnerSessionInSubagentMode,
    dataRole: isOwnerSessionInSubagentMode ? 'owner' : currentRole,
    dataProfileId: isOwnerSessionInSubagentMode ? signedInOwnerProfileId : cloudProfileId,
  };
}

export function resolveOwnerSubagent(subagents = [], ownerId = '') {
  if (!ownerId || !Array.isArray(subagents)) return null;
  const matches = subagents.filter((item) => item && item.linkedOwnerId === ownerId);
  if (!matches.length) return null;
  if (matches.length === 1) return matches[0];
  return [...matches].sort((a, b) => (
    String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
  ))[0];
}
