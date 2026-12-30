import { useEffect, useState } from 'react';
import { acceptFieldInviteCloud, getFieldInviteCloud } from '../lib/firestoreApi';

const CLOSED = {
  accepted: 'This invite has already been used. Ask for a new one if you need it.',
  revoked: 'This invite was cancelled by the person who sent it.',
  expired: 'This invite has expired. Ask the person who sent it for a new one.',
};

function Panel({ title, children }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg, #f6f4ef)', padding: 24,
    }}
    >
      <section className="card" aria-labelledby="invite-title" style={{ width: 'min(440px, 100%)', padding: 28, boxShadow: '0 12px 40px rgba(0,0,0,0.08)' }}>
        <div style={{ fontWeight: 700, fontSize: 22, letterSpacing: '-0.02em' }}>Clariva</div>
        <h1 id="invite-title" style={{ fontSize: 18, margin: '16px 0 8px' }}>{title}</h1>
        {children}
      </section>
    </div>
  );
}

/**
 * What someone sees when they open a field-team invite link while Clariva is connected to the cloud.
 * Signed out they sign up or sign in as an on-site worker (`renderAuth`); signed in as one they join.
 */
export default function CloudInviteFlow({
  token, session, renderAuth, onJoined, onSignOut, onClose,
}) {
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  useEffect(() => {
    let active = true;
    setInfo(null);
    setLoadError('');
    getFieldInviteCloud(token)
      .then((result) => { if (active) setInfo(result); })
      .catch((error) => { if (active) setLoadError(error.message || 'This invite link is not valid.'); });
    return () => { active = false; };
  }, [token]);

  const join = async () => {
    setJoining(true);
    setJoinError('');
    try {
      const result = await acceptFieldInviteCloud(token);
      onJoined(result);
    } catch (error) {
      setJoinError(error.message || 'Could not join the team. Try again.');
      setJoining(false);
    }
  };

  if (loadError) {
    return (
      <Panel title="This invite link is not valid">
        <p className="readonly-note" role="alert">{loadError}</p>
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onClose}>Go to Clariva</button>
      </Panel>
    );
  }
  if (!info) {
    return <Panel title="Checking your invite…"><p className="readonly-note" role="status">One moment.</p></Panel>;
  }
  if (info.state !== 'pending') {
    return (
      <Panel title="This invite can’t be used">
        <p className="readonly-note" role="status">{CLOSED[info.state] || 'This invite is no longer valid.'}</p>
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onClose}>Go to Clariva</button>
      </Panel>
    );
  }

  const intro = `${info.inviterName} invited you to join their team${info.roleTitle ? ` as ${info.roleTitle}` : ''}.`;

  if (!session) {
    return renderAuth({
      lockedRole: 'field',
      startMode: 'signup',
      notice: `${intro} Create an on-site worker account, or sign in to one, to accept.`,
    });
  }
  if (!session.profile) {
    return <Panel title="Loading your account…"><p className="readonly-note" role="status">One moment.</p></Panel>;
  }
  if (session.profile.role !== 'field') {
    return (
      <Panel title="This invite is for an on-site worker account">
        <p className="readonly-note">{intro} You are signed in with a different kind of account. Sign out, then create or use an on-site worker account to join.</p>
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onSignOut}>Sign out</button>
        <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Go to Clariva</button>
      </Panel>
    );
  }
  return (
    <Panel title={`Join ${info.inviterName}’s team`}>
      <p className="readonly-note">{intro} You will see the jobs and homes they share with you.</p>
      {joinError && <div role="alert" className="app-alert" style={{ marginBottom: 12 }}>{joinError}</div>}
      <button type="button" className="btn btn-primary" style={{ width: '100%' }} disabled={joining} onClick={join}>
        {joining ? 'Joining…' : 'Join the team'}
      </button>
      <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Not now</button>
    </Panel>
  );
}
