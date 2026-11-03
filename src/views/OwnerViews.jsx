import { useState } from 'react';
import Icon from '../components/Icon';
import ProfileAvatar from '../components/ProfileAvatar';
import { ReservationsView } from './AgentViews';

export function OwnerDashboardView({ context }) {
  const {
    ownerById, currentOwner, ownerListings, ownerReservations, pendingOwnerRequests = [],
    go, activateSubagent, subagents = [], ownerTasks = [],
  } = context;

  const [showSubagentModal, setShowSubagentModal] = useState(false);
  const [mode, setMode] = useState('existing'); // 'existing' | 'new'
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');

  const owner = ownerById(currentOwner);
  const props = ownerListings;
  const avgOcc = props.length
    ? Math.round(props.reduce((sum, l) => sum + parseInt(l.occ, 10), 0) / props.length)
    : 0;
  const paidTotal = ownerReservations.filter((r) => r.paidStatus === 'Paid').reduce((sum, r) => sum + r.paid, 0);
  const pending = ownerReservations.filter((r) => r.paidStatus !== 'Paid').reduce((sum, r) => sum + r.paid, 0);
  const confirmedStays = ownerReservations.filter((reservation) => reservation.status === 'confirmed').length;
  const openTasks = ownerTasks.filter((task) => task.ownerId === currentOwner && !task.done).length;
  const existingSubagent = (subagents || []).find((s) => s.linkedOwnerId === currentOwner);

  const handleActivate = () => {
    if (mode === 'existing') {
      activateSubagent?.({ useExistingDetails: true });
    } else {
      activateSubagent?.({
        useExistingDetails: false,
        name: newName.trim() || owner?.name,
        email: newEmail.trim() || null,
      });
    }
    setShowSubagentModal(false);
    setNewName('');
    setNewEmail('');
  };

  return (
    <div className="view active">
      <div className="dashboard-hero owner-dashboard-hero">
        <div className="greeting">
          <div className="dashboard-eyebrow">Owner overview</div>
          <h1>Good morning, {owner?.name.split(' ')[0]}</h1>
          <div className="date">Here's how your portfolio is performing — statements are pulled straight from your agent's ledger.</div>
        </div>
        <div className="quick-actions">
          <button
            className="btn btn-ghost"
            type="button"
            aria-describedby={pendingOwnerRequests.length ? 'owner-pending-reservations' : undefined}
            onClick={() => go('owner-reservations')}
          >
            View reservations{pendingOwnerRequests.length > 0 && (
              <>
                <span className="nav-badge" aria-hidden="true">{pendingOwnerRequests.length}</span>
                <span className="sr-only" id="owner-pending-reservations">
                  {pendingOwnerRequests.length} pending booking requests
                </span>
              </>
            )}
          </button>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              setMode(existingSubagent ? 'existing' : 'new');
              setNewName(owner?.name || '');
              setShowSubagentModal(true);
            }}
          >
            Operate as Subagent
          </button>
        </div>
      </div>

      <div className="kpi-row dashboard-metrics">
        <div className="card kpi"><div className="kpi-label">Your properties</div><div className="kpi-value mono-num">{props.length}</div><div className="kpi-footnote">In your portfolio</div></div>
        <div className="card kpi"><div className="kpi-label">Avg. occupancy</div><div className="kpi-value">{avgOcc}%</div><div className="kpi-footnote">Across your homes</div></div>
        <div className="card kpi"><div className="kpi-label">Confirmed stays</div><div className="kpi-value mono-num">{confirmedStays}</div><div className="kpi-footnote">Your agent manages bookings</div></div>
        <div className="card kpi"><div className="kpi-label">Revenue collected</div><div className="kpi-value mono-num">${paidTotal.toLocaleString()}</div><div className="kpi-footnote">${pending.toLocaleString()} pending payout</div></div>
      </div>

      <div className="dashboard-columns owner-dashboard-columns">
        <section className="dashboard-panel">
          <div className="dashboard-section-head">
            <div><h2>Your properties</h2><p>Performance across your homes.</p></div>
            <button type="button" className="chip-link" onClick={() => go('owner-listings')}>View all →</button>
          </div>
          <div className="owner-property-grid">
            {props.map((listing) => (
              <article className="card owner-property-card" key={listing.id}>
                <div className="owner-property-art"><span>⌂</span><span className="owner-property-occupancy">{listing.occ}</span></div>
                <div className="owner-property-info">
                  <b>{listing.name}</b>
                  <span>{listing.type}</span>
                  <div className="owner-property-rate">${listing.rate}<small> / night</small></div>
                </div>
              </article>
            ))}
            {props.length === 0 && <div className="card dashboard-empty">No properties are linked to your account yet.</div>}
          </div>
        </section>
        <section className="dashboard-panel">
          <div className="dashboard-section-head">
            <div><h2>At a glance</h2><p>Updates from your property team.</p></div>
          </div>
          <div className="card dashboard-list">
            <button className="dashboard-row" type="button" onClick={() => go('owner-reservations')}>
              <span className={`dashboard-row-icon${pendingOwnerRequests.length ? ' is-alert' : ''}`}>{pendingOwnerRequests.length || '✓'}</span>
              <span className="dashboard-row-copy"><b>{pendingOwnerRequests.length ? `${pendingOwnerRequests.length} guest request${pendingOwnerRequests.length === 1 ? '' : 's'} pending` : 'No pending guest requests'}</b><small>Your agent manages booking decisions.</small></span>
              <span className="attn-arrow">→</span>
            </button>
            <button className="dashboard-row" type="button" onClick={() => go('owner-tasks')}>
              <span className="dashboard-row-icon">{openTasks}</span>
              <span className="dashboard-row-copy"><b>{openTasks} open task{openTasks === 1 ? '' : 's'}</b><small>Check property work and due dates.</small></span>
              <span className="attn-arrow">→</span>
            </button>
            <button className="dashboard-row" type="button" onClick={() => go('owner-onsite-chat')}>
              <span className="dashboard-row-icon">↗</span>
              <span className="dashboard-row-copy"><b>Talk to your on-site team</b><small>Messages stay linked to a property.</small></span>
              <span className="attn-arrow">→</span>
            </button>
          </div>
        </section>
      </div>

      {showSubagentModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="subagent-modal-title"
          className="drawer-backdrop"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 80,
          }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowSubagentModal(false); }}
        >
          <div
            className="card"
            style={{ width: 'min(420px, 92vw)', padding: 24, boxShadow: '0 12px 40px rgba(0,0,0,0.18)' }}
          >
            <h2 id="subagent-modal-title" style={{ margin: '0 0 8px', fontSize: 18 }}>Operate as Subagent</h2>
            <p className="readonly-note" style={{ marginBottom: 16 }}>
              Switch into full agent tools. You will appear as a normal agent to clients and other agents.
              Internally this is labeled Sub-agent so you always know you are in operator mode.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="subagent-mode"
                  checked={mode === 'existing'}
                  onChange={() => setMode('existing')}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>Use my current details</strong>
                  <div className="readonly-note">
                    {existingSubagent
                      ? `Continue as “${existingSubagent.name}”`
                      : `Create Sub-agent profile as “${owner?.name}”`}
                  </div>
                </span>
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="subagent-mode"
                  checked={mode === 'new'}
                  onChange={() => setMode('new')}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>Create new Subagent details</strong>
                  <div className="readonly-note">Choose a different display name (still linked to your owner account)</div>
                </span>
              </label>
            </div>

            {mode === 'new' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                <label>
                  <span className="readonly-note">Display name</span>
                  <input
                    className="role-select"
                    style={{ width: '100%', marginTop: 4 }}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={owner?.name || 'Subagent name'}
                  />
                </label>
                <label>
                  <span className="readonly-note">Email (optional)</span>
                  <input
                    className="role-select"
                    style={{ width: '100%', marginTop: 4 }}
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="subagent@example.com"
                  />
                </label>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn btn-ghost" type="button" onClick={() => setShowSubagentModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="button" onClick={handleActivate}>
                {mode === 'existing' && existingSubagent ? 'Switch to Subagent' : 'Activate Subagent'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function OwnerListingsView({ context }) {
  const { AGENTS, CAL_START, GUESTS, INBOX_THREADS, RESERVATIONS, activeThreadGuest, agentById, agentListings, agentOwners, currentAgent, currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go, guestById, listingById, listings, notices, openGuest, openGuestThread, openListing, openListingEditor, openReservation, ownerAgents, ownerById, ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent, sendOwnerNotice, setActiveThreadGuest } = context;
  

    return <div className="view active">
      <div className="page-head">
        <div><h1 className="page-title">Listings</h1><div className="page-sub">Post your buildings and apartments, and set the nightly price. Your agents see this catalogue as read-only.</div></div>
        <button className="btn btn-primary" type="button" onClick={() => openListingEditor()}>+ Add listing</button>
      </div>
      <div className="listing-grid">
        {ownerListings.map((l) => (
          <div className="card listing-card" key={l.id}>
            <button className="listing-photo" type="button" aria-label={`View listing ${l.name}`} onClick={() => openListing(l.id)} style={{ cursor: 'pointer' }}><Icon name="home2" /></button>
            <div className="listing-body">
              <button className="chip-link" type="button" onClick={() => openListing(l.id)} style={{ fontSize: '14.5px', fontWeight: 600, marginBottom: '2px' }}>{l.name}</button>
              <div className="listing-meta">{l.type} · managed by {agentById(l.agentId)?.name || '—'}</div>
              <div className="listing-stats">
                <span className="price-tag">${l.rate}/night</span>
                <button className="chip-link" type="button" onClick={() => openListingEditor(l.id)}><Icon name="link" />Edit listing</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>;
  
}

export function OwnerFinancialsView({ context }) {
  const { AGENTS, CAL_START, GUESTS, INBOX_THREADS, RESERVATIONS, activeThreadGuest, agentById, agentListings, agentOwners, currentAgent, currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go, guestById, listingById, listings, notices, openGuest, openGuestThread, openListing, openListingEditor, openReservation, ownerAgents, ownerById, ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent, sendOwnerNotice, setActiveThreadGuest } = context;
  

    return <div className="view active">
      <div className="page-head"><div><h1 className="page-title">Financials</h1><div className="page-sub">Statements for your properties — the same reservation ledger your agent works from, filtered to you and locked to view-only.</div></div></div>
      <div className="card">
        <table>
          <thead><tr><th>Reservation</th><th>Property</th><th>Dates</th><th>Gross</th><th>Management fee (15%)</th><th>Net payout</th><th>Status</th></tr></thead>
          <tbody>
            {ownerReservations.slice().sort((a, b) => a.in.localeCompare(b.in)).map((r) => {
              const l = listingById(r.listing);
              const fee = Math.round(r.paid * 0.15);
              const net = r.paid - fee;
              return (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td>
                  <td>{l.name}</td>
                  <td>{fmtDate(r.in)} → {fmtDate(r.out)}</td>
                  <td className="mono">${r.paid.toLocaleString()}</td>
                  <td className="mono">${fee.toLocaleString()}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>${net.toLocaleString()}</td>
                  <td><span className={`pill ${r.paidStatus === 'Paid' ? 'pill-confirmed' : 'pill-pending'}`}>{r.paidStatus}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>;
  
}

export function OwnerReportsView({ context }) {
  const { AGENTS, CAL_START, GUESTS, INBOX_THREADS, RESERVATIONS, activeThreadGuest, agentById, agentListings, agentOwners, currentAgent, currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go, guestById, listingById, listings, notices, openGuest, openGuestThread, openListing, openListingEditor, openReservation, ownerAgents, ownerById, ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent, sendOwnerNotice, setActiveThreadGuest } = context;
  

    return <div className="view active">
      <div className="page-head"><div><h1 className="page-title">Reports</h1><div className="page-sub">Occupancy performance across your properties.</div></div></div>
      <div className="card" style={{ padding: '20px' }}>
        {ownerListings.map((l) => (
          <div key={l.id} style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '5px' }}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="mono">{l.occ}</span></div>
            <div style={{ background: 'var(--line-soft)', borderRadius: '6px', height: '8px' }}><div style={{ width: l.occ, background: 'var(--blue)', height: '8px', borderRadius: '6px' }} /></div>
          </div>
        ))}
      </div>
    </div>;
  
}

export function OwnerNoticesView({ context }) {
  const {
    agentById, currentOwner, fmtDate, notices, ownerAgents, ownerListings,
    sendOwnerNotice, noticeTarget, setNoticeTarget, listingById,
  } = context;
  const [requestType, setRequestType] = useState('general');
  const [listingId, setListingId] = useState(ownerListings[0]?.id || '');
  const [text, setText] = useState('');
  const [justSent, setJustSent] = useState(false);

  const sent = [...notices].filter((n) => n.ownerId === currentOwner).sort((a, b) => b.date.localeCompare(a.date));

  const [sendError, setSendError] = useState('');
  const handleSend = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setSendError('');
    if (!text.trim()) {
      setSendError('Type a note first.');
      return;
    }
    if (typeof sendOwnerNotice !== 'function') {
      setSendError('Send is not connected. Re-copy App.jsx from the update zip.');
      return;
    }
    const ok = sendOwnerNotice({
      target: noticeTarget,
      text,
      requestType,
      listingId: listingId || null,
    });
    if (ok === false) {
      setSendError('Could not send. Try again.');
      return;
    }
    setText('');
    setJustSent(true);
    window.setTimeout(() => setJustSent(false), 4000);
  };

  const typeLabel = {
    general: 'General note',
    maintenance: 'Repair needed',
    pricing: 'Pricing change',
    block_dates: 'Block dates',
    guest_issue: 'Guest problem',
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notices</h1>
          <div className="page-sub">
            Send an important message to the agent managing your property. Notices go to agents only.
          </div>
        </div>
      </div>
      <form className="card" style={{ padding: '16px 18px', marginBottom: '16px' }} onSubmit={handleSend}>
        <div className="drawer-label" style={{ marginBottom: '8px' }}>New notice</div>
        <label className="sr-only" htmlFor="notice-type">Notice topic</label>
        <select
          className="role-select"
          id="notice-type"
          name="notice-type"
          value={requestType}
          onChange={(e) => setRequestType(e.target.value)}
          style={{ width: '100%', marginBottom: '8px' }}
        >
          <option value="general">General note</option>
          <option value="maintenance">Repair needed</option>
          <option value="pricing">Pricing change</option>
          <option value="block_dates">Block dates</option>
          <option value="guest_issue">Guest problem</option>
        </select>
        <label className="sr-only" htmlFor="notice-listing">Property</label>
        <select
          className="role-select"
          id="notice-listing"
          name="notice-listing"
          value={listingId}
          onChange={(e) => setListingId(e.target.value)}
          style={{ width: '100%', marginBottom: '8px' }}
        >
          <option value="">All / unspecified property</option>
          {ownerListings.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="notice-target">Send notice to</label>
        <select
          className="role-select"
          id="notice-target"
          name="notice-target"
          value={noticeTarget}
          onChange={(event) => setNoticeTarget(event.target.value)}
          style={{ width: '100%', marginBottom: '8px' }}
        >
          <option value="all">All agents</option>
          {ownerAgents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <label className="sr-only" htmlFor="notice-text">Notice message</label>
        <p className="readonly-note" style={{ margin: '0 0 8px' }}>
          A notice sends a message to agents only. It does not change a booking or calendar, or create a task.
          Contact on-site staff separately in On-site chat.
        </p>
        <textarea
          id="notice-text"
          name="notice-text"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={requestType === 'maintenance' ? 'What needs fixing? (e.g. AC not cooling)' : 'Write your note…'}
          style={{ width: '100%', minHeight: '70px', border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontFamily: 'inherit', fontSize: '13.5px', resize: 'vertical' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
          <span className="readonly-note">Only your selected agent or agents will see this.</span>
          {sendError && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{sendError}</div>}
          {justSent && (
            <div style={{ background: 'var(--success-soft)', border: '1px solid var(--success)', borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 8 }}>
              Notice sent to {noticeTarget === 'all' ? 'all your agents' : 'your selected agent'}.
            </div>
          )}
          <button className="btn btn-primary" type="submit" disabled={!text.trim()}>
            {justSent ? 'Sent!' : 'Send'}
          </button>
        </div>
      </form>
      <div className="card">
        {sent.length ? sent.map((n) => (
          <div className="property-readonly" key={n.id} style={{ alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: '13px' }}>
                {n.requestType ? (typeLabel[n.requestType] || n.requestType) : 'Notice'}
                {n.agentId === 'all' ? ' · all agents' : agentById(n.agentId) ? ` · ${agentById(n.agentId).name}` : ''}
              </div>
              {n.listingId && (
                <div className="readonly-note">{listingById?.(n.listingId)?.name || n.listingId}</div>
              )}
              <div style={{ fontSize: '13px', marginTop: '3px' }}>{n.text}</div>
            </div>
            <div className="readonly-note">{fmtDate(n.date)}</div>
          </div>
        )) : (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-faint)' }}>No notices sent yet.</div>
        )}
      </div>
    </div>
  );
}

export function OwnerAgentHubView({ context }) {
  const { go, ownerAgents, ownerListings, openProfile, setNoticeTarget } = context;
  

    return (
      <div className="view active">
        <div className="page-head"><div><h1 className="page-title">Agent Hub</h1><div className="page-sub">See which agents are managing your properties and the homes in their care.</div></div></div>
        <div className="card">
          {ownerAgents.length === 0 && (
            <div className="readonly-note" style={{ padding: 20, textAlign: 'center' }}>
              No agents are currently linked to your properties.
            </div>
          )}
          {ownerAgents.map((a) => {
            const managed = ownerListings.filter((l) => l.agentId === a.id).map((l) => l.name).join(', ');
            return (
              <div className="property-readonly" key={a.id}>
              <button
                type="button"
                className="profile-chat-link"
                aria-label={`View ${a.name}'s profile`}
                onClick={() => openProfile('agent', a.id, a)}
              >
                <ProfileAvatar person={a} />
                <span className="profile-chat-copy"><b>{a.name}</b><small>{a.role} · manages {managed || 'your portfolio'}</small></span>
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                style={{ padding: '6px 12px', fontSize: '12px' }}
                onClick={() => {
                  setNoticeTarget(a.id);
                  go('owner-notices');
                }}
              >
                Message
              </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  
}


export function OwnerJobUpdatesView({ context }) {
  const {
    ownerJobUpdates = [],
    currentOwner,
    markOwnerJobRead,
  } = context;

  const updates = [...ownerJobUpdates]
    .filter((u) => u.ownerId === currentOwner)
    .sort((a, b) => b.at.localeCompare(a.at));
  const unread = updates.filter((u) => !u.read).length;

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Job updates</h1>
          <div className="page-sub">
            A record of work on-site staff have marked complete, including their notes and proof photos.
            {unread ? ` ${unread} new.` : ''}
          </div>
        </div>
      </div>
      <div className="card">
        {updates.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-faint)' }}>
            No finished jobs yet. When a cleaner or repair person marks a job done on your home, it appears here.
          </div>
        )}
        {updates.map((u) => (
          <div
            key={u.id}
            className="property-readonly"
            style={{
              alignItems: 'flex-start',
              borderLeft: u.read ? undefined : '3px solid var(--success)',
              cursor: 'pointer',
            }}
            onClick={() => !u.read && markOwnerJobRead?.(u.id)}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                {u.taskTitle}
                {!u.read && <span style={{ color: 'var(--success)', marginLeft: 8, fontSize: 11 }}>New</span>}
              </div>
              <div className="readonly-note">{u.listingName} · by {u.staffName}</div>
              {u.note && <div style={{ fontSize: 13, marginTop: 4 }}>{u.note}</div>}
              {u.proofPhotos?.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {u.proofPhotos.map((src, i) => (
                    <img key={i} src={src} alt={`Proof ${i + 1}`} style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />
                  ))}
                </div>
              )}
            </div>
            <div className="readonly-note">{new Date(u.at).toLocaleString()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function OwnerTasksView({ context }) {
  const {
    ownerTasks = [], addOwnerTask, completeOwnerTask,
    ownerListings = [], FIELD_STAFF = [], currentOwner,
  } = context;
  const [title, setTitle] = useState('');
  const [listingId, setListingId] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');

  const mine = ownerTasks.filter((t) => t.ownerId === currentOwner);

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Tasks</h1>
          <div className="page-sub">Keep a personal list of property work and track its progress here.</div>
        </div>
      </div>
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <input className="role-select" style={{ flex: '2 1 180px' }} placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className="role-select" aria-label="Task property" style={{ flex: '1 1 140px' }} value={listingId} onChange={(e) => setListingId(e.target.value)}>
            <option value="">Property (optional)</option>
            {ownerListings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select className="role-select" aria-label="Tracked responsible person" style={{ flex: '1 1 140px' }} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Responsible person (optional)</option>
            {FIELD_STAFF.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            <option value="agent">Agent</option>
          </select>
          <input className="role-select" type="date" aria-label="Task due date" style={{ flex: '0 1 140px' }} value={due} onChange={(e) => setDue(e.target.value)} />
          <button className="btn btn-primary" type="button" onClick={() => {
            if (!title.trim()) return;
            addOwnerTask?.({ title: title.trim(), listingId: listingId || null, assigneeId: assignee || null, dueDate: due || null });
            setTitle(''); setListingId(''); setAssignee(''); setDue('');
          }}>+ Add task</button>
        </div>
        <p className="readonly-note" style={{ margin: '10px 0 0' }}>
          This tracker is saved in this browser and is not shared with your team or synced across devices.
          Naming a responsible person is a private label, not a work assignment or notification.
          Use On-site chat to coordinate directly with staff.
        </p>
      </div>
      <div className="card">
        {mine.length === 0 && <div style={{ padding: 24, textAlign: 'center' }} className="readonly-note">No tasks yet.</div>}
        {mine.map((t) => (
          <div key={t.id} className="property-readonly" style={{ alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, textDecoration: t.done ? 'line-through' : undefined }}>{t.title}</div>
              <div className="readonly-note">
                {t.listingName || 'No property'} · {t.assigneeName || 'No responsible person'}
                {t.dueDate ? ` · due ${t.dueDate}` : ''} · {t.status || (t.done ? 'done' : 'open')}
              </div>
            </div>
            {!t.done && (
              <button className="btn btn-ghost" type="button" onClick={() => completeOwnerTask?.(t.id)}>Mark done</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function OwnerOnsiteChatView({ context }) {
  const {
    ownerListings = [], FIELD_STAFF = [], dispatchFieldMessage, fieldMessagesAll = [],
    currentOwner, ownerById, agentById, openProfile,
  } = context;
  const [staffId, setStaffId] = useState(FIELD_STAFF[0]?.id || '');
  const [listingId, setListingId] = useState(ownerListings[0]?.id || '');
  const [text, setText] = useState('');

  const owner = ownerById?.(currentOwner);
  const activeListing = ownerListings.find((listing) => listing.id === listingId);
  const hostAgent = activeListing ? agentById?.(activeListing.agentId) : null;
  const ownerMessages = (fieldMessagesAll || [])
    .filter((message) => message.fromRole === 'owner' && message.fromId === currentOwner)
    .sort((first, second) => (second.at || '').localeCompare(first.at || ''));

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">On-site chat</h1>
          <div className="page-sub">Have a direct, property-linked conversation with on-site staff. Messages here do not create or assign tasks.</div>
        </div>
      </div>
      {hostAgent && (
        <div className="owner-host-contact card">
          <div className="readonly-note">Your hosting contact for {activeListing.name}</div>
          <button
            type="button"
            className="profile-chat-link"
            aria-label={`View ${hostAgent.name}'s profile`}
            onClick={() => openProfile('agent', hostAgent.id, hostAgent)}
          >
            <ProfileAvatar person={hostAgent} />
            <span className="profile-chat-copy"><b>{hostAgent.name}</b><small>{hostAgent.role} · View host profile</small></span>
          </button>
        </div>
      )}
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <select className="role-select" aria-label="Chat property" value={listingId} onChange={(e) => setListingId(e.target.value)}>
            {ownerListings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select className="role-select" aria-label="On-site contact" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            {FIELD_STAFF.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.role}</option>)}
          </select>
          <input className="role-select" aria-label="On-site message" style={{ flex: 1, minWidth: 180 }} placeholder="Message…" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-primary" type="button" onClick={() => {
            if (!text.trim()) return;
            dispatchFieldMessage?.({ toStaffId: staffId, listingId, text: text.trim(), fromRole: 'owner', fromId: currentOwner, fromName: owner?.name });
            setText('');
          }}>Send</button>
        </div>
      </div>
      <div className="card">
        <div className="drawer-label" style={{ padding: '16px 18px 0' }}>Your conversations</div>
        {ownerMessages.length === 0 && (
          <div className="readonly-note" style={{ padding: 20, textAlign: 'center' }}>No conversations yet. Send a message to start one.</div>
        )}
        {ownerMessages.map((m) => (
          <div key={m.id} className="property-readonly" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>To {FIELD_STAFF.find((f) => f.id === m.toStaffId)?.name || m.toStaffId} · {ownerListings.find((l) => l.id === m.listingId)?.name || m.listingId}</div>
            <div style={{ fontSize: 13 }}>{m.text}</div>
            <div className="readonly-note">{m.at ? new Date(m.at).toLocaleString() : ''}</div>
            {(m.replies || []).map((r) => (
              <div key={r.id} style={{ marginLeft: 12, padding: 8, background: 'var(--paper)', borderRadius: 8, width: '100%' }}>
                <b>{r.fromName}</b><span className="readonly-note"> · {new Date(r.at).toLocaleString()}</span>
                <div style={{ fontSize: 13 }}>{r.text}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OwnerViews({ view, context }) {
  switch (view) {
    case 'owner-dashboard': return <OwnerDashboardView context={context} />;
    case 'owner-reservations': return <ReservationsView context={context} canDecide={false} />;
    case 'owner-listings': return <OwnerListingsView context={context} />;
    case 'owner-financials': return <OwnerFinancialsView context={context} />;
    case 'owner-reports': return <OwnerReportsView context={context} />;
    case 'owner-notices': return <OwnerNoticesView context={context} />;
    case 'owner-job-updates': return <OwnerJobUpdatesView context={context} />;
    case 'owner-agent-hub': return <OwnerAgentHubView context={context} />;
    case 'owner-tasks': return <OwnerTasksView context={context} />;
    case 'owner-onsite-chat': return <OwnerOnsiteChatView context={context} />;
    default: return null;
  }
}
