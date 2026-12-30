import { useCallback, useEffect, useState } from 'react';
import { checkVerification, resendVerification } from '../lib/auth';
import { authErrorMessage } from '../lib/authErrors';

const NOT_YET = 'Not verified yet. Open the link in your email, then try again.';

/** Held here after sign-up or sign-in until the person confirms their email address. */
export default function VerifyEmailScreen({
  email, alreadySent = false, cooldownSeconds = 60, onVerified, onSignOut, onContinueDemo,
}) {
  const [notice, setNotice] = useState(alreadySent ? `We sent a verification link to ${email}.` : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setTimeout(() => setWait((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const check = useCallback(async ({ quiet = false } = {}) => {
    setError('');
    if (!quiet) setBusy(true);
    try {
      const result = await checkVerification();
      if (result.verified) onVerified?.(result.session);
      else if (!quiet) setError(NOT_YET);
    } catch (err) {
      if (!quiet) setError(authErrorMessage(err));
    } finally {
      if (!quiet) setBusy(false);
    }
  }, [onVerified]);

  // Verifying happens in another tab or app, so look again whenever this page comes back into view.
  useEffect(() => {
    const onFocus = () => { check({ quiet: true }); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [check]);

  const resend = async () => {
    setError('');
    setBusy(true);
    try {
      await resendVerification();
      setNotice(`Verification link sent to ${email}. Check your spam folder too.`);
      setWait(cooldownSeconds);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg, #f6f4ef)', padding: 24,
    }}
    >
      <section className="card" aria-labelledby="verify-title" style={{ width: 'min(420px, 100%)', padding: 28, boxShadow: '0 12px 40px rgba(0,0,0,0.08)' }}>
        <div style={{ fontWeight: 700, fontSize: 22, letterSpacing: '-0.02em' }}>Clariva</div>
        <h1 id="verify-title" style={{ fontSize: 18, margin: '16px 0 6px' }}>Verify your email</h1>
        <p className="readonly-note" style={{ marginTop: 0 }}>
          Confirm <strong>{email}</strong> to open your workspace. Open the link in the email we send you, then come back here.
        </p>

        {notice && <div role="status" className="readonly-note" style={{ marginBottom: 12 }}>{notice}</div>}
        {error && <div role="alert" className="app-alert" style={{ marginBottom: 12 }}>{error}</div>}

        <button type="button" className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={() => check()}>
          {busy ? 'Please wait…' : 'I’ve verified — continue'}
        </button>
        <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} disabled={busy || wait > 0} onClick={resend}>
          {wait > 0 ? `Resend email in ${wait}s` : alreadySent || notice ? 'Resend verification email' : 'Send verification email'}
        </button>
        <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={onSignOut}>
          Use a different account
        </button>
        {onContinueDemo && (
          <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={onContinueDemo}>
            Continue offline (demo)
          </button>
        )}
      </section>
    </div>
  );
}
