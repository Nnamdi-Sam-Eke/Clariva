import { useState } from 'react';
import { inviteState, inviteUrl, listingsForLink } from '../lib/invites';
import ProfileAvatar from '../components/ProfileAvatar';

const fmt = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const linkFor = (invite) => inviteUrl(invite.token, { origin: window.location.origin, pathname: window.location.pathname });

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    return false;
  }
}

/** Owners (and agents, for properties they created) invite field workers and manage their team here. */
export default function FieldTeamView({ context }) {
  const {
    currentRole, currentOwner, currentAgent, listings, FIELD_STAFF, invites = [], fieldLinks = [],
    createFieldInvite, revokeFieldInvite, removeFieldLink, setStatusMessage,
  } = context;
  const principal = currentRole === 'owner'
    ? { role: 'owner', id: currentOwner }
    : { role: 'agent', id: currentAgent };
  const myListings = listingsForLink({ principalRole: principal.role, principalId: principal.id }, listings);
  const [label, setLabel] = useState('');
  const [roleTitle, setRoleTitle] = useState('Cleaner');
  const [fresh, setFresh] = useState(null);
  const now = new Date().toISOString();

  const mine = invites.filter((invite) => invite.inviterRole === principal.role && invite.inviterId === principal.id);
  const pending = mine.filter((invite) => inviteState(invite, now) === 'pending');
  const closed = mine.filter((invite) => inviteState(invite, now) !== 'pending').slice(-5).reverse();
  const team = fieldLinks.filter((link) => link.principalRole === principal.role && link.principalId === principal.id);

  const canInvite = principal.role === 'owner' || myListings.length > 0;

  const create = async (event) => {
    event.preventDefault();
    // Signed in, the server makes the invite, so wait for it.
    const invite = await createFieldInvite({ label, roleTitle });
    if (!invite) return;
    setFresh(invite);
    setLabel('');
  };
  const copy = async (invite) => {
    const ok = await copyText(linkFor(invite));
    setStatusMessage(ok ? 'Invite link copied.' : 'Could not copy automatically. Select the link and copy it.');
  };
  const whatsapp = (invite) => `https://wa.me/?text=${encodeURIComponent(`You're invited to join my field team on Clariva: ${linkFor(invite)}`)}`;
  const staffName = (id) => FIELD_STAFF.find((staff) => staff.id === id) || { id, name: 'Field worker' };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Field team</h1>
          <div className="page-sub">Invite cleaners and maintenance staff. They see only the homes you manage for them.</div>
        </div>
      </div>

      {!canInvite ? (
        <div className="card" style={{ padding: 20 }}>
          <p>Field workers are invited by the owner of a property. Properties you create yourself can have your own team — add one from Listings first.</p>
        </div>
      ) : (
        <div className="card field-team-card">
          <h2 className="field-team-title">Invite a field worker</h2>
          <form className="field-team-form" onSubmit={create}>
            <label className="day-controls-field">Who is this for? <span className="readonly-note">(optional)</span>
              <input className="drawer-input" value={label} maxLength="80" onChange={(event) => setLabel(event.target.value)} placeholder="e.g. Chinedu, the plumber" />
            </label>
            <label className="day-controls-field">Their role
              <input className="drawer-input" value={roleTitle} maxLength="60" onChange={(event) => setRoleTitle(event.target.value)} />
            </label>
            <button className="btn btn-primary" type="submit">Create invite link</button>
          </form>
          {fresh && (
            <div className="field-team-fresh" role="status">
              <div>Share this link. It works once and expires on {fmt(fresh.expiresAt)}.</div>
              <input className="drawer-input" readOnly aria-label="Invite link" value={linkFor(fresh)} onFocus={(event) => event.target.select()} />
              <div className="day-controls-buttons">
                <button type="button" className="btn btn-ghost" onClick={() => copy(fresh)}>Copy link</button>
                <a className="btn btn-ghost" href={whatsapp(fresh)} target="_blank" rel="noreferrer">Share on WhatsApp</a>
              </div>
            </div>
          )}
        </div>
      )}

      {pending.length > 0 && (
        <div className="card field-team-card">
          <h2 className="field-team-title">Waiting to join</h2>
          <ul className="field-team-list">
            {pending.map((invite) => (
              <li key={invite.id}>
                <div>
                  <strong>{invite.label || 'Unnamed invite'}</strong>
                  <div className="readonly-note">{invite.roleTitle} · expires {fmt(invite.expiresAt)}</div>
                </div>
                <div className="day-controls-buttons">
                  <button type="button" className="chip-link" onClick={() => copy(invite)} aria-label={`Copy invite link for ${invite.label || 'unnamed invite'}`}>Copy link</button>
                  <button type="button" className="chip-link" onClick={() => revokeFieldInvite(invite.id)} aria-label={`Cancel invite for ${invite.label || 'unnamed invite'}`}>Cancel</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card field-team-card">
        <h2 className="field-team-title">Your team</h2>
        {team.length === 0 ? <p className="readonly-note">No one has joined yet. When someone opens your invite link and joins, they appear here.</p> : (
          <ul className="field-team-list">
            {team.map((link) => {
              const staff = staffName(link.staffId);
              return (
                <li key={link.id}>
                  <div className="field-team-person">
                    <ProfileAvatar person={staff} />
                    <div>
                      <strong>{staff.name}</strong>
                      <div className="readonly-note">{[staff.role, staff.phone].filter(Boolean).join(' · ')} · joined {fmt(link.createdAt)}</div>
                    </div>
                  </div>
                  <button type="button" className="chip-link" onClick={() => removeFieldLink(link.id)} aria-label={`Remove ${staff.name} from my team`}>Remove</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {closed.length > 0 && (
        <div className="readonly-note" style={{ marginTop: 8 }}>
          Recent invites: {closed.map((invite) => `${invite.label || 'Unnamed'} (${inviteState(invite, now)})`).join(', ')}
        </div>
      )}
    </div>
  );
}
