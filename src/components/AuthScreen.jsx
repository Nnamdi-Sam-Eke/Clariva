import { useState } from 'react';
import { signIn, signUp } from '../lib/auth';

const ROLES = [
  { id: 'owner', label: 'Owner' },
  { id: 'agent', label: 'Agent' },
  { id: 'client', label: 'Client / Guest' },
  { id: 'field', label: 'On-site / Field' },
];

export default function AuthScreen({ onAuthenticated, onContinueDemo }) {
  const [mode, setMode] = useState('signin'); // signin | signup
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('owner');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = mode === 'signup'
        ? await signUp({ email: email.trim(), password, name: name.trim(), role })
        : await signIn({ email: email.trim(), password });
      onAuthenticated?.(result);
    } catch (err) {
      const msg = err?.code === 'auth/email-already-in-use'
        ? 'That email is already registered. Sign in instead.'
        : err?.code === 'auth/invalid-credential' || err?.code === 'auth/wrong-password'
          ? 'Wrong email or password.'
          : err?.code === 'auth/weak-password'
            ? 'Password should be at least 6 characters.'
            : err?.code === 'auth/network-request-failed'
              ? 'Network error — check internet, authorized domains (localhost / your IP), and try again. Or use Continue offline (demo).'
              : err?.message || 'Something went wrong.';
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
            {mode === 'signin' ? 'Sign in to your workspace' : 'Create your account'}
          </div>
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
          </>
        )}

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

        <label style={{ display: 'block', marginBottom: 16 }}>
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

        {error && (
          <div role="alert" className="app-alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>

        <div style={{ marginTop: 16, textAlign: 'center', fontSize: 13 }}>
          {mode === 'signin' ? (
            <>
              No account?{' '}
              <button type="button" className="chip-link" onClick={() => { setMode('signup'); setError(''); }}>
                Sign up
              </button>
            </>
          ) : (
            <>
              Already registered?{' '}
              <button type="button" className="chip-link" onClick={() => { setMode('signin'); setError(''); }}>
                Sign in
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

        <div className="readonly-note" style={{ marginTop: 16, textAlign: 'center', fontSize: 11 }}>
          Offline demo uses local data only. Sign in to sync with Firebase.
        </div>
      </form>
    </div>
  );
}
