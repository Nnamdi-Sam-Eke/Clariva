import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  onAuthStateChanged,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebase';
import { getUserProfile, upsertUserProfile } from './firestoreApi';

/**
 * Sign up with email/password and create users/{uid} profile.
 * @param {{ email: string, password: string, name: string, role: string }} opts
 */
export async function signUp({ email, password, name, role = 'owner' }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const uid = cred.user.uid;
  if (name) {
    await updateProfile(cred.user, { displayName: name });
  }
  await upsertUserProfile(uid, {
    email,
    name: name || email.split('@')[0],
    role, // 'agent' | 'owner' | 'client' | 'field' | 'subagent'
    ...(role === 'agent' ? { agentProfileId: uid } : {}),
    ...(role === 'owner' ? { ownerProfileId: uid } : {}),
    ...(role === 'client' ? { guestProfileId: uid } : {}),
    ...(role === 'field' ? { fieldProfileId: uid } : {}),
    createdAt: new Date().toISOString(),
  });
  return { user: cred.user, profile: await getUserProfile(uid) };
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
      createdAt: new Date().toISOString(),
    });
    profile = await getUserProfile(cred.user.uid);
  }
  return { user: cred.user, profile };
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
