import { useState } from 'react';
import { inviteState } from '../lib/invites';

/**
 * The page someone sees after opening an invite link. Stays on this device for now: real sign-in
 * replaces the "existing account" picker when accounts move to Firestore.
 */
export default function InviteLanding({
  invite, inviterName, staff, onAccept, onClose,
}) {
  const [mode, setMode] = useState('new');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [staffId, setStaffId] = useState('');
  const [error, setError] = useState('');
  const state = invite ? inviteState(invite) : 'missing';

  const message = {
    missing: 'This invite link is not valid on this device.',
    accepted: 'This invite has already been used.',
    revoked: 'This invite was cancelled by the person who sent it.',
    expired: 'This invite has expired. Ask for a new link.',
  }[state];

  const submit = (event) => {
    event.preventDefault();
    const result = onAccept({ mode, person: { name, phone }, staffId });
    if (result) setError(result);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: 'var(--paper)' }}>
      <main className="card invite-landing" aria-labelledby="invite-title">
        {message ? (
          <>
            <h1 id="invite-title" className="invite-title">Invite unavailable</h1>
            <p role="alert">{message}</p>
            <button type="button" className="btn btn-primary" onClick={onClose}>Continue to Clariva</button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <h1 id="invite-title" className="invite-title">Join {inviterName}’s field team</h1>
            <p className="readonly-note">{invite.label ? `This invite is for ${invite.label}. ` : ''}You’ll be added as {invite.roleTitle.toLowerCase()} and see only the homes they manage for you.</p>
            <fieldset className="day-controls-actions" style={{ margin: '12px 0' }}>
              <legend>How do you want to join?</legend>
              <label className={`day-action${mode === 'new' ? ' on' : ''}`}><input type="radio" name="join-mode" checked={mode === 'new'} onChange={() => setMode('new')} /> I’m new to Clariva</label>
              <label className={`day-action${mode === 'existing' ? ' on' : ''}`}><input type="radio" name="join-mode" checked={mode === 'existing'} onChange={() => setMode('existing')} /> I already have a field account</label>
            </fieldset>
            {mode === 'new' ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <label className="day-controls-field">Your name
                  <input className="drawer-input" value={name} maxLength="80" onChange={(event) => setName(event.target.value)} autoComplete="name" />
                </label>
                <label className="day-controls-field">Phone number <span className="readonly-note">(optional)</span>
                  <input className="drawer-input" value={phone} maxLength="30" inputMode="tel" onChange={(event) => setPhone(event.target.value)} autoComplete="tel" />
                </label>
              </div>
            ) : (
              <label className="day-controls-field">Your account
                <select className="drawer-input" value={staffId} onChange={(event) => setStaffId(event.target.value)}>
                  <option value="">Choose your name</option>
                  {staff.map((person) => <option value={person.id} key={person.id}>{person.name}</option>)}
                </select>
              </label>
            )}
            {error && <div className="booking-error" role="alert">{error}</div>}
            <div className="day-controls-buttons" style={{ marginTop: 14 }}>
              <button type="submit" className="btn btn-primary">Join team</button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Not now</button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
