import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  onAuthStateChanged,
  reload,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebase';
import { getUserProfile, upsertUserProfile } from './firestoreApi';

/** Turn off to let people into the workspace before they confirm their email. */
export const REQUIRE_VERIFIED_EMAIL = true;

/** True when this signed-in user must confirm their email before using the workspace. */
export const needsEmailVerification = (user) => REQUIRE_VERIFIED_EMAIL && Boolean(user) && user.emailVerified === false;

/**
 * Where a session goes: 'out' (show sign-in), 'verify' (hold on the verify-email screen) or 'enter' (open the workspace).
 * Kept pure so the rule is tested even though the app skips sign-in under test.
 */
export function routeSession(session) {
  if (!session?.user) return 'out';
  return needsEmailVerification(session.user) ? 'verify' : 'enter';
}

/**
 * Sign up with email/password and create users/{uid} profile.
 * @param {{ email: string, password: string, name: string, role: string, termsVersion?: string }} opts
 * `termsVersion` records which Terms and Privacy Policy the person agreed to, and when.
 */
export async function signUp({
  email, password, name, role = 'owner', termsVersion, subagentInvite = null,
}) {
  const effectiveRole = subagentInvite ? 'agent' : role;
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const uid = cred.user.uid;
  if (name) {
    await updateProfile(cred.user, { displayName: name });
  }
  const linkFields = (effectiveRole === 'agent' && subagentInvite?.token && subagentInvite?.ownerProfileId && subagentInvite?.ownerUid)
    ? {
      isSubagent: true,
      linkedOwnerId: subagentInvite.ownerProfileId,
      linkedOwnerUid: subagentInvite.ownerUid,
      linkedOwnerName: subagentInvite.ownerName || 'Owner',
      subagentInviteToken: subagentInvite.token,
    }
    : {};
  await upsertUserProfile(uid, {
    email,
    name: name || email.split('@')[0],
    role: effectiveRole, // 'agent' | 'owner' | 'client' | 'field' | 'subagent'
    ...(effectiveRole === 'agent' ? { agentProfileId: uid } : {}),
    ...(effectiveRole === 'owner' ? { ownerProfileId: uid } : {}),
    ...(effectiveRole === 'client' ? { guestProfileId: uid } : {}),
    ...(effectiveRole === 'field' ? { fieldProfileId: uid } : {}),
    ...linkFields,
    createdAt: new Date().toISOString(),
    ...(termsVersion ? { termsVersion, termsAcceptedAt: new Date().toISOString() } : {}),
  });
  // A failed email must not undo a created account; the verify screen offers a resend.
  let verificationSent = true;
  try {
    await sendEmailVerification(cred.user);
  } catch (err) {
    verificationSent = false;
  }
  return { user: cred.user, profile: await getUserProfile(uid), verificationSent };
}

export async function signIn({ email, password }) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  let profile = await getUserProfile(cred.user.uid);
  // Backfill profile if missing (e.g. created outside the app)
  if (!profile) {
    await upsertUserProfile(cred.user.uid, {
      email: cred.user.email,
      name: cred.user.displayName || cred.user.email?.split('@')[0] || 'User',
      role: 'owner',
      ownerProfileId: cred.user.uid,
      createdAt: new Date().toISOString(),
    });
    profile = await getUserProfile(cred.user.uid);
  }
  return { user: cred.user, profile };
}

/** Sends the verification email again to whoever is signed in. */
export async function resendVerification() {
  const user = auth.currentUser;
  if (!user) throw Object.assign(new Error('Not signed in.'), { code: 'auth/no-current-user' });
  await sendEmailVerification(user);
}

/**
 * Re-reads the signed-in user from Firebase (it does not tell the page when someone verifies).
 * Returns { verified: false } or { verified: true, session } ready to open the workspace.
 */
export async function checkVerification() {
  const current = auth.currentUser;
  if (!current) throw Object.assign(new Error('Not signed in.'), { code: 'auth/no-current-user' });
  await reload(current);
  const user = auth.currentUser;
  if (needsEmailVerification(user)) return { verified: false };
  // A fresh token carries the verified flag, which the security rules will rely on later.
  if (typeof user.getIdToken === 'function') await user.getIdToken(true);
  return { verified: true, session: { user, profile: await getUserProfile(user.uid) } };
}

/**
 * Emails a password-reset link. An unknown address looks exactly like a known one, so the form
 * cannot be used to find out who has an account.
 */
export async function sendPasswordReset(email) {
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
  }
}

export async function signOut() {
  await fbSignOut(auth);
}

/** Subscribe to auth state. Callback receives { user, profile } or null. */
export function watchAuth(callback) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback(null);
      return;
    }
    try {
      const profile = await getUserProfile(user.uid);
      callback({ user, profile });
    } catch (err) {
      console.error('watchAuth profile load failed', err);
      callback({ user, profile: null });
    }
  });
}
