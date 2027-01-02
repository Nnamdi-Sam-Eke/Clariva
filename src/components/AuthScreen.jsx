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
  onAuthenticated,
  onContinueDemo,
  lockedRole = '',
  startMode = 'signin',
  notice = '',
  subagentInvite = null,
  onCancel = null,
}) {
  const [mode, setMode] = useState(startMode); // signin | signup | reset
  const [resetSent, setResetSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState(subagentInvite ? 'agent' : (lockedRole || 'owner'));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setResetSent(false);
  };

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
          email: email.trim(),
          password,
          name: name.trim(),
          role: subagentInvite ? 'agent' : role,
          termsVersion: LEGAL_VERSION,
          ...(subagentInvite ? { subagentInvite } : {}),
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
    <div className="auth-page">
      <form onSubmit={submit} className="card auth-card">
        <div className="auth-head">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Clariva</span>
          </div>
          <div className="readonly-note auth-subtitle">
            {mode === 'signin' ? 'Sign in to your workspace' : mode === 'signup' ? 'Create your account' : 'Reset your password'}
          </div>
          {notice && <div className="readonly-note auth-notice" role="note">{notice}</div>}
        </div>

        {mode !== 'reset' && (
          <div
            className="auth-mode-tabs"
            role="tablist"
            aria-label="Account access"
            style={{ '--auth-tab-idx': mode === 'signup' ? 1 : 0 }}
          >
            <span className="auth-mode-thumb" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={`auth-mode-pill ${mode === 'signin' ? 'active' : ''}`}
              onClick={() => switchMode('signin')}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-mode-pill ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => switchMode('signup')}
            >
              Sign up
            </button>
          </div>
        )}

        <div className="auth-panel" key={mode} role={mode !== 'reset' ? 'tabpanel' : undefined}>
          {mode === 'signup' && (
            <>
              <label className="auth-field">
                <span className="readonly-note">Full name</span>
                <input
                  className="role-select auth-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoComplete="name"
                />
              </label>
              {!lockedRole && !subagentInvite ? (
                <label className="auth-field">
                  <span className="readonly-note">Role</span>
                  <select
                    className="role-select auth-input"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                  >
                    {ROLES.map((r) => (
                      <option key={r.id} value={r.id}>{r.label}</option>
                    ))}
                  </select>
                </label>
              ) : subagentInvite ? (
                <div className="readonly-note" style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg, #f6f4ef)' }}>
                  Role: <strong>Agent</strong> (linked to {subagentInvite.ownerName || 'Owner'}’s account)
                </div>
              ) : null}
            </>
          )}

          {resetSent ? (
            <div role="status" className="readonly-note auth-reset-sent">
              If an account exists for <strong>{email.trim()}</strong>, a password reset link is on its way. Check your inbox and spam folder.
            </div>
          ) : (
            <label className="auth-field">
              <span className="readonly-note">Email</span>
              <input
                className="role-select auth-input"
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
              <label className={`auth-field ${mode === 'signin' ? 'auth-field-tight' : ''}`}>
                <span className="readonly-note">Password</span>
                <input
                  className="role-select auth-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                />
              </label>

              {mode === 'signin' && (
                <div className="auth-forgot">
                  <button type="button" className="chip-link" onClick={() => switchMode('reset')}>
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
            <div role="alert" className="app-alert auth-error">
              {error}
            </div>
          )}

          {!resetSent && (
            <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
            </button>
          )}

          {mode === 'reset' && (
            <div className="auth-reset-links">
              {resetSent && (
                <>
                  <button type="button" className="chip-link" onClick={() => setResetSent(false)}>
                    Use a different email
                  </button>
                  {' · '}
                </>
              )}
              <button type="button" className="chip-link" onClick={() => switchMode('signin')}>
                Back to sign in
              </button>
            </div>
          )}
        </div>

        {onCancel && (
          <button
            type="button"
            className="btn btn-ghost auth-demo-btn"
            onClick={onCancel}
          >
            Back to normal sign in
          </button>
        )}

        {onContinueDemo && (
          <button
            type="button"
            className="btn btn-ghost auth-demo-btn"
            onClick={onContinueDemo}
          >
            Continue offline (demo)
          </button>
        )}

        <nav className="legal-links" aria-label="Legal">
          <a href="?page=terms" target="_blank" rel="noopener noreferrer">Terms<span className="sr-only"> of Service (opens in a new tab)</span></a>
          <a href="?page=privacy" target="_blank" rel="noopener noreferrer">Privacy<span className="sr-only"> Policy (opens in a new tab)</span></a>
        </nav>

        <div className="readonly-note auth-footnote">
          Offline demo uses local data only. Sign in to sync with Firebase.
        </div>
      </form>
    </div>
  );
}
