import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCreateUser = vi.fn();
const mockSignIn = vi.fn();
const mockSignOut = vi.fn();
const mockUpdateProfile = vi.fn();
const mockOnAuthStateChanged = vi.fn();
const mockGetUserProfile = vi.fn();
const mockUpsertUserProfile = vi.fn();

vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: (...args) => mockCreateUser(...args),
  signInWithEmailAndPassword: (...args) => mockSignIn(...args),
  signOut: (...args) => mockSignOut(...args),
  onAuthStateChanged: (...args) => mockOnAuthStateChanged(...args),
  updateProfile: (...args) => mockUpdateProfile(...args),
}));

vi.mock('./firebase', () => ({
  auth: { currentUser: null },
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
});
