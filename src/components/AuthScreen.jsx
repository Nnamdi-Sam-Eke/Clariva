import { useState } from 'react';
import { sendPasswordReset, signIn, signUp } from '../lib/auth';
import { authErrorMessage } from '../lib/authErrors';
import { LEGAL_VERSION } from '../legal/content';

const ROLES = [
  { id: 'owner', label: 'Owner' },
  { id: 'agent', label: 'Agent' },
  { id: 'client', label: 'Client / Guest' },
  { id: 'field', label: 'On-site / Field' },
];

/**
 * `lockedRole` fixes the account type (an invite to a field team only makes sense for an on-site worker),
 * `startMode` opens on sign-up, and `notice` explains why the person is here.
 */
export default function AuthScreen({
  onAuthenticated, onContinueDemo, lockedRole = '', startMode = 'signin', notice = '',
}) {
  const [mode, setMode] = useState(startMode); // signin | signup | reset
  const [resetSent, setResetSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState(lockedRole || 'owner');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(email.trim());
        setResetSent(true);
        return;
      }
      if (mode === 'signup' && !agreed) {
        setError('Please agree to the Terms of Service and Privacy Policy to create an account.');
        return;
      }
      const result = mode === 'signup'
        ? await signUp({
          email: email.trim(), password, name: name.trim(), role, termsVersion: LEGAL_VERSION,
        })
        : await signIn({ email: email.trim(), password });
      onAuthenticated?.(result);
    } catch (err) {
      const msg = authErrorMessage(err);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg, #f6f4ef)',
        padding: 24,
      }}
    >
      <form
        onSubmit={submit}
        className="card"
        style={{
          width: 'min(400px, 100%)',
          padding: 28,
          boxShadow: '0 12px 40px rgba(0,0,0,0.08)',
        }}
      >
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 22, letterSpacing: '-0.02em' }}>Clariva</div>
          <div className="readonly-note" style={{ marginTop: 4 }}>
            {mode === 'signin' ? 'Sign in to your workspace' : mode === 'signup' ? 'Create your account' : 'Reset your password'}
          </div>
          {notice && <div className="readonly-note auth-notice" role="note" style={{ marginTop: 10 }}>{notice}</div>}
        </div>

        {mode === 'signup' && (
          <>
            <label style={{ display: 'block', marginBottom: 12 }}>
              <span className="readonly-note">Full name</span>
              <input
                className="role-select"
                style={{ width: '100%', marginTop: 4 }}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoComplete="name"
              />
            </label>
            {!lockedRole && (
            <label style={{ display: 'block', marginBottom: 12 }}>
              <span className="readonly-note">Role</span>
              <select
                className="role-select"
                style={{ width: '100%', marginTop: 4 }}
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </label>
            )}
          </>
        )}

        {resetSent ? (
          <div role="status" className="readonly-note" style={{ marginBottom: 16 }}>
            If an account exists for <strong>{email.trim()}</strong>, a password reset link is on its way. Check your inbox and spam folder.
          </div>
        ) : (
        <label style={{ display: 'block', marginBottom: 12 }}>
          <span className="readonly-note">Email</span>
          <input
            className="role-select"
            style={{ width: '100%', marginTop: 4 }}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </label>
        )}

        {mode !== 'reset' && (
          <>
            <label style={{ display: 'block', marginBottom: mode === 'signin' ? 6 : 16 }}>
              <span className="readonly-note">Password</span>
              <input
                className="role-select"
                style={{ width: '100%', marginTop: 4 }}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              />
            </label>

            {mode === 'signin' && (
              <div style={{ marginBottom: 14, textAlign: 'right', fontSize: 13 }}>
                <button type="button" className="chip-link" onClick={() => { setMode('reset'); setError(''); setResetSent(false); }}>
                  Forgot password?
                </button>
              </div>
            )}
          </>
        )}

        {mode === 'signup' && (
          <label className="terms-agree">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>
              I agree to the{' '}
              <a href="?page=terms" target="_blank" rel="noopener noreferrer">Terms of Service<span className="sr-only"> (opens in a new tab)</span></a>
              {' '}and{' '}
              <a href="?page=privacy" target="_blank" rel="noopener noreferrer">Privacy Policy<span className="sr-only"> (opens in a new tab)</span></a>.
            </span>
          </label>
        )}

        {error && (
          <div role="alert" className="app-alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        {!resetSent && (
          <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: '100%' }}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </button>
        )}

        <div style={{ marginTop: 16, textAlign: 'center', fontSize: 13 }}>
          {mode === 'signin' && (
            <>
              No account?{' '}
              <button type="button" className="chip-link" onClick={() => { setMode('signup'); setError(''); }}>
                Sign up
              </button>
            </>
          )}
          {mode === 'signup' && (
            <>
              Already registered?{' '}
              <button type="button" className="chip-link" onClick={() => { setMode('signin'); setError(''); }}>
                Sign in
              </button>
            </>
          )}
          {mode === 'reset' && (
            <>
              {resetSent && (
                <>
                  <button type="button" className="chip-link" onClick={() => setResetSent(false)}>
                    Use a different email
                  </button>
                  {' · '}
                </>
              )}
              <button type="button" className="chip-link" onClick={() => { setMode('signin'); setError(''); setResetSent(false); }}>
                Back to sign in
              </button>
            </>
          )}
        </div>

        {onContinueDemo && (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: '100%', marginTop: 12 }}
            onClick={onContinueDemo}
          >
            Continue offline (demo)
          </button>
        )}

        <nav className="legal-links" aria-label="Legal">
          <a href="?page=terms" target="_blank" rel="noopener noreferrer">Terms<span className="sr-only"> of Service (opens in a new tab)</span></a>
          <a href="?page=privacy" target="_blank" rel="noopener noreferrer">Privacy<span className="sr-only"> Policy (opens in a new tab)</span></a>
        </nav>

        <div className="readonly-note" style={{ marginTop: 16, textAlign: 'center', fontSize: 11 }}>
          Offline demo uses local data only. Sign in to sync with Firebase.
        </div>
      </form>
    </div>
  );
}
