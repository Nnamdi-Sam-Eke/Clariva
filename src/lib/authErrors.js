/** Turns a Firebase Auth error into a message a person can act on. */
export function authErrorMessage(err) {
  switch (err?.code) {
    case 'auth/email-already-in-use':
      return 'That email is already registered. Sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Wrong email or password.';
    case 'auth/invalid-email':
      return 'That email address does not look right.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error — check internet, authorized domains (localhost / your IP), and try again. Or use Continue offline (demo).';
    case 'auth/no-current-user':
      return 'Your session has ended. Sign in again.';
    default:
      return err?.message || 'Something went wrong.';
  }
}
