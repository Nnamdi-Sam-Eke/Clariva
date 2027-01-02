import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCreateUser = vi.fn();
const mockSignIn = vi.fn();
const mockSignOut = vi.fn();
const mockUpdateProfile = vi.fn();
const mockOnAuthStateChanged = vi.fn();
const mockSendVerification = vi.fn();
const mockSendReset = vi.fn();
const mockReload = vi.fn();
const fakeAuth = { currentUser: null };
const mockGetUserProfile = vi.fn();
const mockUpsertUserProfile = vi.fn();

vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: (...args) => mockCreateUser(...args),
  signInWithEmailAndPassword: (...args) => mockSignIn(...args),
  signOut: (...args) => mockSignOut(...args),
  onAuthStateChanged: (...args) => mockOnAuthStateChanged(...args),
  updateProfile: (...args) => mockUpdateProfile(...args),
  sendEmailVerification: (...args) => mockSendVerification(...args),
  sendPasswordResetEmail: (...args) => mockSendReset(...args),
  reload: (...args) => mockReload(...args),
}));

vi.mock('./firebase', () => ({
  auth: fakeAuth,
  db: {},
  default: {},
}));

vi.mock('./firestoreApi', () => ({
  getUserProfile: (...args) => mockGetUserProfile(...args),
  upsertUserProfile: (...args) => mockUpsertUserProfile(...args),
}));

describe('auth helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeAuth.currentUser = null;
  });

  it('signUp creates Auth user, profile, and returns session', async () => {
    const user = { uid: 'u1', email: 'owner@test.com' };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({
      id: 'u1',
      email: 'owner@test.com',
      name: 'Adaeze',
      role: 'owner',
    });

    const { signUp } = await import('./auth');
    const result = await signUp({
      email: 'owner@test.com',
      password: 'secret12',
      name: 'Adaeze',
      role: 'owner',
    });

    expect(mockCreateUser).toHaveBeenCalled();
    expect(mockUpdateProfile).toHaveBeenCalledWith(user, { displayName: 'Adaeze' });
    expect(mockUpsertUserProfile).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        email: 'owner@test.com',
        name: 'Adaeze',
        role: 'owner',
      }),
    );
    expect(result.user.uid).toBe('u1');
    expect(result.profile.role).toBe('owner');
    // Without a terms version nothing about acceptance is saved.
    expect(mockUpsertUserProfile.mock.calls[0][1]).not.toHaveProperty('termsVersion');
  });

  it('saves which terms version a new person agreed to, and when', async () => {
    const user = { uid: 'u11', email: 't@test.com' };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({ id: 'u11', role: 'client' });
    const { signUp } = await import('./auth');
    await signUp({
      email: 't@test.com', password: 'secret12', name: 'T', role: 'client', termsVersion: '2026-12-draft',
    });
    const saved = mockUpsertUserProfile.mock.calls[0][1];
    expect(saved.termsVersion).toBe('2026-12-draft');
    expect(Number.isNaN(Date.parse(saved.termsAcceptedAt))).toBe(false);
  });

  it('links a newly signed-up agent account to the inviting owner when subagentInvite is provided', async () => {
    const user = { uid: 'sub-uid-2', email: 'subagent2@test.com' };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({
      id: 'sub-uid-2',
      role: 'agent',
      agentProfileId: 'sub-uid-2',
      isSubagent: true,
      linkedOwnerId: 'owner-1',
    });
    const { signUp } = await import('./auth');
    await signUp({
      email: 'subagent2@test.com',
      password: 'secret12',
      name: 'Second Agent',
      role: 'owner', // must be forced to agent when subagentInvite is passed
      subagentInvite: {
        token: 'abcdef0123456789abcdef0123456789',
        ownerProfileId: 'owner-1',
        ownerUid: 'owner-uid-1',
        ownerName: 'Adaeze',
      },
    });
    expect(mockUpsertUserProfile).toHaveBeenCalledWith(
      'sub-uid-2',
      expect.objectContaining({
        role: 'agent',
        agentProfileId: 'sub-uid-2',
        isSubagent: true,
        linkedOwnerId: 'owner-1',
        linkedOwnerUid: 'owner-uid-1',
        linkedOwnerName: 'Adaeze',
        subagentInviteToken: 'abcdef0123456789abcdef0123456789',
      }),
    );
  });

  it('links field accounts to their profile ID for task assignments', async () => {
    const user = { uid: 'field-uid', email: 'field@test.com' };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({ id: 'field-uid', role: 'field', fieldProfileId: 'field-uid' });

    const { signUp } = await import('./auth');
    await signUp({ email: 'field@test.com', password: 'secret12', name: 'Field Staff', role: 'field' });

    expect(mockUpsertUserProfile).toHaveBeenCalledWith(
      'field-uid',
      expect.objectContaining({ role: 'field', fieldProfileId: 'field-uid' }),
    );
  });

  it('signIn loads existing profile', async () => {
    const user = { uid: 'u2', email: 'agent@test.com', displayName: 'Sam' };
    mockSignIn.mockResolvedValue({ user });
    mockGetUserProfile.mockResolvedValue({
      id: 'u2',
      email: 'agent@test.com',
      name: 'Sam',
      role: 'agent',
    });

    const { signIn } = await import('./auth');
    const result = await signIn({ email: 'agent@test.com', password: 'secret12' });

    expect(mockSignIn).toHaveBeenCalled();
    expect(mockUpsertUserProfile).not.toHaveBeenCalled();
    expect(result.profile.role).toBe('agent');
  });

  it('signIn backfills profile when missing', async () => {
    const user = { uid: 'u3', email: 'new@test.com', displayName: null };
    mockSignIn.mockResolvedValue({ user });
    mockGetUserProfile
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'u3',
        email: 'new@test.com',
        name: 'new',
        role: 'owner',
      });
    mockUpsertUserProfile.mockResolvedValue(undefined);

    const { signIn } = await import('./auth');
    const result = await signIn({ email: 'new@test.com', password: 'secret12' });

    expect(mockUpsertUserProfile).toHaveBeenCalledWith(
      'u3',
      expect.objectContaining({ email: 'new@test.com', role: 'owner' }),
    );
    expect(result.profile.role).toBe('owner');
  });

  it('signOut calls Firebase signOut', async () => {
    mockSignOut.mockResolvedValue(undefined);
    const { signOut } = await import('./auth');
    await signOut();
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('watchAuth forwards signed-in session with profile', async () => {
    const user = { uid: 'u4', email: 'x@test.com' };
    mockGetUserProfile.mockResolvedValue({ id: 'u4', role: 'client', name: 'Guest' });
    mockOnAuthStateChanged.mockImplementation((_auth, cb) => {
      cb(user);
      return () => {};
    });

    const { watchAuth } = await import('./auth');
    const seen = await new Promise((resolve) => {
      watchAuth((session) => resolve(session));
    });

    expect(seen.user.uid).toBe('u4');
    expect(seen.profile.role).toBe('client');
  });

  it('watchAuth forwards null when signed out', async () => {
    mockOnAuthStateChanged.mockImplementation((_auth, cb) => {
      cb(null);
      return () => {};
    });

    const { watchAuth } = await import('./auth');
    const seen = await new Promise((resolve) => {
      watchAuth((session) => resolve(session));
    });

    expect(seen).toBeNull();
  });

  it('signUp sends the verification email and reports it', async () => {
    const user = { uid: 'u5', email: 'v@test.com', emailVerified: false };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({ id: 'u5', role: 'owner' });
    mockSendVerification.mockResolvedValue(undefined);

    const { signUp } = await import('./auth');
    const result = await signUp({ email: 'v@test.com', password: 'secret12', name: 'V', role: 'owner' });
    expect(mockSendVerification).toHaveBeenCalledWith(user);
    expect(result.verificationSent).toBe(true);
  });

  it('keeps the new account when the verification email fails to send', async () => {
    const user = { uid: 'u6', email: 'w@test.com', emailVerified: false };
    mockCreateUser.mockResolvedValue({ user });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpsertUserProfile.mockResolvedValue(undefined);
    mockGetUserProfile.mockResolvedValue({ id: 'u6', role: 'agent' });
    mockSendVerification.mockRejectedValue({ code: 'auth/network-request-failed' });

    const { signUp } = await import('./auth');
    const result = await signUp({ email: 'w@test.com', password: 'secret12', name: 'W', role: 'agent' });
    expect(result.verificationSent).toBe(false);
    expect(result.profile.role).toBe('agent');
  });

  it('routes a session by whether the email is verified', async () => {
    const { routeSession, needsEmailVerification } = await import('./auth');
    expect(routeSession(null)).toBe('out');
    expect(routeSession(false)).toBe('out');
    expect(routeSession({ user: { uid: 'a', emailVerified: false } })).toBe('verify');
    expect(routeSession({ user: { uid: 'a', emailVerified: true } })).toBe('enter');
    // Accounts that report nothing are let through, so only a clear "false" holds someone back.
    expect(routeSession({ user: { uid: 'a' } })).toBe('enter');
    expect(needsEmailVerification(null)).toBe(false);
  });

  it('resends the verification email to the signed-in user', async () => {
    const { resendVerification } = await import('./auth');
    await expect(resendVerification()).rejects.toMatchObject({ code: 'auth/no-current-user' });
    fakeAuth.currentUser = { uid: 'u7', emailVerified: false };
    mockSendVerification.mockResolvedValue(undefined);
    await resendVerification();
    expect(mockSendVerification).toHaveBeenCalledWith(fakeAuth.currentUser);
  });

  it('checks verification by re-reading the user, and only opens the workspace when verified', async () => {
    const { checkVerification } = await import('./auth');
    await expect(checkVerification()).rejects.toMatchObject({ code: 'auth/no-current-user' });

    const getIdToken = vi.fn().mockResolvedValue('token');
    fakeAuth.currentUser = { uid: 'u8', emailVerified: false, getIdToken };
    mockReload.mockResolvedValue(undefined);
    expect(await checkVerification()).toEqual({ verified: false });
    expect(mockReload).toHaveBeenCalledWith(fakeAuth.currentUser);
    expect(getIdToken).not.toHaveBeenCalled();

    mockReload.mockImplementation(async () => { fakeAuth.currentUser.emailVerified = true; });
    mockGetUserProfile.mockResolvedValue({ id: 'u8', role: 'owner' });
    const result = await checkVerification();
    expect(result.verified).toBe(true);
    expect(result.session.profile.role).toBe('owner');
    expect(getIdToken).toHaveBeenCalledWith(true);
  });

  it('sends a password reset and treats an unknown email like a known one', async () => {
    const { sendPasswordReset } = await import('./auth');
    mockSendReset.mockResolvedValue(undefined);
    await sendPasswordReset('a@test.com');
    expect(mockSendReset).toHaveBeenCalledWith(fakeAuth, 'a@test.com');

    mockSendReset.mockRejectedValue({ code: 'auth/user-not-found' });
    await expect(sendPasswordReset('nobody@test.com')).resolves.toBeUndefined();

    mockSendReset.mockRejectedValue({ code: 'auth/too-many-requests' });
    await expect(sendPasswordReset('a@test.com')).rejects.toMatchObject({ code: 'auth/too-many-requests' });
  });
});
