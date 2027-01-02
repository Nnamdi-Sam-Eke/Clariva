import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import PropertyPhoto from '../components/PropertyPhoto';
import { OwnerNoticesView } from './NoticeViews';
import { OwnerAgentDirectoryView, OwnerHoldRequestsView } from './ConnectionViews';
import ProfileAvatar from '../components/ProfileAvatar';
import CatalogueShareButton from '../components/CatalogueShareButton';
import { ReservationsView } from './AgentViews';
import { useIsMobileViewport } from '../components/BottomNav';
import {
  NEW_LISTING_CURRENCY, formatMoney, formatRate, formatTotals, listingCurrency, reservationCurrency, sumByCurrency,
} from '../lib/money';

function OwnerDashboardTasks({ tasks, go }) {
  const openTasks = tasks.filter((task) => !task.done);
  const visibleTasks = [...openTasks].sort((first, second) => (
    (first.dueDate || '9999-12-31').localeCompare(second.dueDate || '9999-12-31')
  )).slice(0, 3);

  return (
    <details className="owner-dashboard-task-details">
      <summary className="dashboard-row">
        <span className="dashboard-row-icon">{openTasks.length}</span>
        <span className="dashboard-row-copy">
          <b>{openTasks.length} open task{openTasks.length === 1 ? '' : 's'}</b>
          <small>Expand to see task details.</small>
        </span>
        <span className="attn-arrow" aria-hidden="true">⌄</span>
      </summary>
      <div className="owner-dashboard-task-list">
        {visibleTasks.length === 0
          ? <div className="readonly-note">No open tasks.</div>
          : visibleTasks.map((task) => (
            <div className="owner-dashboard-task" key={task.id}>
              <b>{task.title}</b>
              <small>{task.listingName || 'No property'} · {task.status || 'open'}{task.dueDate ? ` · due ${task.dueDate}` : ''}</small>
            </div>
          ))}
        {openTasks.length > visibleTasks.length && (
          <div className="readonly-note">And {openTasks.length - visibleTasks.length} more</div>
        )}
        <button className="chip-link" type="button" onClick={() => go('owner-tasks')}>Open task list →</button>
      </div>
    </details>
  );
}

export function OwnerDashboardView({ context }) {
  const {
    ownerById, currentOwner, ownerListings, ownerReservations, pendingOwnerRequests = [],
    go, activateSubagent, startLinkedSubagentSignup, isCloudAccount = false, subagents = [], ownerTasks = [], listingById,
  } = context;

  const [showSubagentModal, setShowSubagentModal] = useState(false);
  const [mode, setMode] = useState('existing'); // 'existing' | 'new'
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [subagentBusy, setSubagentBusy] = useState(false);
  const [subagentError, setSubagentError] = useState('');

  const owner = ownerById(currentOwner);
  const props = ownerListings;
  const avgOcc = props.length
    ? Math.round(props.reduce((sum, l) => sum + parseInt(l.occ, 10), 0) / props.length)
    : 0;
  const emptyCurrency = props[0] ? listingCurrency(props[0]) : NEW_LISTING_CURRENCY;
  const currencyOfStay = (r) => reservationCurrency(r, listingById(r.listing));
  const paidTotal = sumByCurrency(ownerReservations.filter((r) => r.paidStatus === 'Paid'), (r) => r.paid, currencyOfStay);
  const pending = sumByCurrency(ownerReservations.filter((r) => r.paidStatus !== 'Paid'), (r) => r.paid, currencyOfStay);
  const confirmedStays = ownerReservations.filter((reservation) => reservation.status === 'confirmed').length;
  const openTasks = ownerTasks.filter((task) => task.ownerId === currentOwner && !task.done).length;
  const matchingSubagents = (subagents || []).filter((s) => s && s.linkedOwnerId === currentOwner && (!isCloudAccount || s.mode !== 'linked-account'));
  const existingSubagent = matchingSubagents.length
    ? [...matchingSubagents].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))[0]
    : null;

  const handleActivate = async () => {
    setSubagentError('');
    if (mode === 'new' && isCloudAccount && startLinkedSubagentSignup) {
      setSubagentBusy(true);
      try {
        await startLinkedSubagentSignup();
        setShowSubagentModal(false);
        setNewName('');
        setNewEmail('');
      } catch (err) {
        setSubagentError(err?.message || 'Could not start linked Agent account setup.');
      } finally {
        setSubagentBusy(false);
      }
      return;
    }
    const result = mode === 'existing'
      ? activateSubagent?.({ useExistingDetails: true })
      : activateSubagent?.({
        useExistingDetails: false,
        name: newName.trim() || owner?.name || 'Sub-agent',
        email: newEmail.trim() || null,
      });
    if (!result) return;
    setShowSubagentModal(false);
    setNewName('');
    setNewEmail('');
  };

  return (
    <div className="view active">
      <div className="dashboard-hero owner-dashboard-hero">
        <div className="greeting">
          <div className="dashboard-eyebrow">Owner overview</div>
          <h1>Good morning, {owner?.name?.split(' ')[0] || 'there'}</h1>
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
              setSubagentError('');
              setMode(existingSubagent || isCloudAccount ? 'existing' : 'new');
              setNewName(existingSubagent?.name || owner?.name || '');
              setNewEmail(existingSubagent?.email || '');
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
        <div className="card kpi"><div className="kpi-label">Revenue collected</div><div className="kpi-value mono-num">{formatTotals(paidTotal, emptyCurrency)}</div><div className="kpi-footnote">{formatTotals(pending, emptyCurrency)} pending payout</div></div>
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
                  <div className="owner-property-rate">{formatRate(listing)}<small> / night</small></div>
                </div>
              </article>
            ))}
            {props.length === 0 && (
              <div className="card dashboard-empty dashboard-empty--cta">
                <div className="dashboard-empty-copy">
                  <b>No properties yet</b>
                  <small>Add your first property to track bookings, occupancy, and payouts.</small>
                </div>
                <button className="btn btn-primary" type="button" onClick={() => context.openListingEditor?.()}>+ Add your first listing</button>
              </div>
            )}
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
            <OwnerDashboardTasks tasks={ownerTasks.filter((task) => task.ownerId === currentOwner)} go={go} />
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
          onKeyDown={(e) => { if (e.key === 'Escape') setShowSubagentModal(false); }}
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
                      ? `Continue as “${existingSubagent.name}”${isCloudAccount ? ' (linked Agent profile saved in Firestore)' : ''}`
                      : `Create linked Agent profile as “${owner?.name || 'Owner'}”${isCloudAccount ? ' using your same name & email' : ''}`}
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
                  <div className="readonly-note">
                    {isCloudAccount
                      ? 'Open a fresh sign-up screen with role set to Agent using a different email, linked to your Owner account'
                      : 'Choose a different display name (still linked to your owner account)'}
                  </div>
                </span>
              </label>
            </div>

            {mode === 'new' && isCloudAccount && (
              <div className="readonly-note" style={{ marginBottom: 16, padding: '10px 12px', borderRadius: 8, background: 'var(--bg, #f6f4ef)' }}>
                You will be signed out of this Owner session to register the new Agent account with its own email and password. Both accounts will be linked by your owner ID automatically.
              </div>
            )}

            {mode === 'new' && !isCloudAccount && (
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

            {subagentError && (
              <div role="alert" className="app-alert" style={{ marginBottom: 12 }}>
                {subagentError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn btn-ghost" type="button" disabled={subagentBusy} onClick={() => setShowSubagentModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="button" disabled={subagentBusy} onClick={handleActivate}>
                {subagentBusy
                  ? 'Please wait…'
                  : mode === 'new' && isCloudAccount
                    ? 'Continue to create Agent account'
                    : mode === 'existing' && existingSubagent
                      ? 'Switch to Subagent'
                      : 'Activate Subagent'}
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
  const { shareCatalogue, canShareCatalogue } = context;

    return <div className="view active">
      <div className="page-head">
        <div><h1 className="page-title">Listings</h1><div className="page-sub">Post your buildings and apartments, and set the nightly price. Your agents see this catalogue as read-only.</div></div>
        <div className="owner-listing-actions">
          <CatalogueShareButton createLink={shareCatalogue} disabled={!canShareCatalogue} listings={ownerListings} />
          <button className="btn btn-primary" type="button" onClick={() => openListingEditor()}>+ Add listing</button>
        </div>
      </div>
      <div className="listing-grid">
        {ownerListings.map((l) => (
          <div className="card listing-card" key={l.id}>
            <button className="listing-photo photo-card" type="button" aria-label={`View listing ${l.name}`} onClick={() => openListing(l.id)} style={{ cursor: 'pointer' }}><PropertyPhoto listing={l} /></button>
            <div className="listing-body">
              <button className="chip-link" type="button" onClick={() => openListing(l.id)} style={{ fontSize: '14.5px', fontWeight: 600, marginBottom: '2px' }}>{l.name}</button>
              <div className="listing-meta">{l.type} · {l.agentId ? <>managed by {agentById(l.agentId)?.name || 'your agent'}</> : <><span className="needs-agent-tag">Needs an agent</span> · <button className="chip-link" type="button" onClick={() => go('owner-agent-directory')}>Find an agent</button></>}</div>
              <div className="listing-stats">
                <span className="price-tag">{formatRate(l)}/night</span>
                <button className="chip-link" type="button" onClick={() => openListingEditor(l.id)}><Icon name="link" />Edit listing</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {ownerListings.length === 0 && (
        <div className="card dashboard-empty dashboard-empty--cta" style={{ marginTop: 12 }}>
          <div className="dashboard-empty-copy">
            <b>No listings yet</b>
            <small>Post your first building or apartment to set pricing and connect with agents.</small>
          </div>
          <button className="btn btn-primary" type="button" onClick={() => openListingEditor()}>+ Add your first listing</button>
        </div>
      )}
    </div>;
  
}

export function OwnerFinancialsView({ context }) {
  const isMobile = useIsMobileViewport(680);
  const { fmtDate, listingById, ownerListings, ownerReservations } = context;
  const sorted = ownerReservations.slice().sort((a, b) => a.in.localeCompare(b.in));
  const emptyCurrency = ownerListings?.[0] ? listingCurrency(ownerListings[0]) : NEW_LISTING_CURRENCY;
  const currencyOfStay = (r) => reservationCurrency(r, listingById(r.listing));
  const grossByCur = sumByCurrency(sorted, (r) => r.paid, currencyOfStay);
  const feeByCur = sumByCurrency(sorted, (r) => Math.round(r.paid * 0.15), currencyOfStay);
  const collectedNetByCur = sumByCurrency(sorted.filter((r) => r.paidStatus === 'Paid'), (r) => r.paid - Math.round(r.paid * 0.15), currencyOfStay);
  const pendingNetByCur = sumByCurrency(sorted.filter((r) => r.paidStatus !== 'Paid'), (r) => r.paid - Math.round(r.paid * 0.15), currencyOfStay);

    return <div className="view active">
      <div className="page-head"><div><h1 className="page-title">Financials</h1><div className="page-sub">Statements for your properties — the same reservation ledger your agent works from, filtered to you and locked to view-only.</div></div></div>
      <div className="cal-summary-bar" aria-label="Payout summary">
        <div className="cal-summary-stat"><small>Gross bookings</small><strong className="mono">{formatTotals(grossByCur, emptyCurrency)}</strong></div>
        <div className="cal-summary-stat"><small>Management fees (15%)</small><strong className="mono">{formatTotals(feeByCur, emptyCurrency)}</strong></div>
        <div className="cal-summary-stat"><small>Net collected</small><strong className="mono" style={{ color: 'var(--success)' }}>{formatTotals(collectedNetByCur, emptyCurrency)}</strong></div>
        <div className="cal-summary-stat"><small>Pending payout</small><strong className="mono" style={{ color: 'var(--warning)' }}>{formatTotals(pendingNetByCur, emptyCurrency)}</strong></div>
      </div>
      {!isMobile ? (
      <div className="card desktop-table-wrap" role="region" aria-label="Financial statements" tabIndex={0}>
        <table>
          <thead><tr><th>Reservation</th><th>Property</th><th>Dates</th><th>Gross</th><th>Management fee (15%)</th><th>Net payout</th><th>Status</th></tr></thead>
          <tbody>
            {sorted.map((r) => {
              const l = listingById(r.listing);
              const cur = reservationCurrency(r, l);
              const fee = Math.round(r.paid * 0.15);
              const net = r.paid - fee;
              return (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td>
                  <td>{l?.name || 'Listing'}</td>
                  <td>{fmtDate(r.in)} → {fmtDate(r.out)}</td>
                  <td className="mono">{formatMoney(r.paid, cur)}</td>
                  <td className="mono">{formatMoney(fee, cur)}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>{formatMoney(net, cur)}</td>
                  <td><span className={`pill ${r.paidStatus === 'Paid' ? 'pill-confirmed' : 'pill-pending'}`}>{r.paidStatus}</span></td>
                </tr>
              );
            })}
            {sorted.length === 0 && <tr><td colSpan={7} className="readonly-note">No payout statements yet.</td></tr>}
          </tbody>
        </table>
      </div>
      ) : (
      <div className="mobile-card-list" aria-label="Financial statements list">
        {sorted.map((r) => {
          const l = listingById(r.listing);
          const cur = reservationCurrency(r, l);
          const fee = Math.round(r.paid * 0.15);
          const net = r.paid - fee;
          return (
            <article className="card mobile-record-card" key={`mf-${r.id}`}>
              <div className="mobile-record-head">
                <span className="mono mobile-record-id">{r.id}</span>
                <span className={`pill ${r.paidStatus === 'Paid' ? 'pill-confirmed' : 'pill-pending'}`}>{r.paidStatus}</span>
              </div>
              <div className="mobile-record-title">{l?.name || 'Listing'}</div>
              <div className="mobile-record-meta">{fmtDate(r.in)} → {fmtDate(r.out)}</div>
              <div className="mobile-record-grid mobile-record-grid--3">
                <div><small>Gross</small><strong className="mono">{formatMoney(r.paid, cur)}</strong></div>
                <div><small>Fee</small><strong className="mono">{formatMoney(fee, cur)}</strong></div>
                <div style={{ textAlign: 'right' }}><small>Net</small><strong className="mono">{formatMoney(net, cur)}</strong></div>
              </div>
            </article>
          );
        })}
        {sorted.length === 0 && (
          <div className="card dashboard-empty">
            <div className="dashboard-empty-copy">
              <b>No statements yet</b>
              <small>Confirmed stays and payouts will appear here automatically.</small>
            </div>
          </div>
        )}
      </div>
      )}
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

export function OwnerAgentHubView({ context }) {
  const { go, ownerAgents, ownerListings, openProfile, setNoticeTarget, agentLinks = [], currentOwner, agentById } = context;
  const pendingLinks = agentLinks.filter((link) => link.ownerId === currentOwner && link.status === 'pending');

    return (
      <div className="view active">
        <div className="page-head"><div><h1 className="page-title">Agent Hub</h1><div className="page-sub">See which agents are managing your properties and the homes in their care.</div></div><button className="btn btn-primary" type="button" onClick={() => go('owner-agent-directory')}>Find an agent</button></div>
        {pendingLinks.length > 0 && (
          <div className="card" style={{ marginBottom: 14, borderLeft: '3px solid var(--warning)' }}>
            <div className="drawer-label" style={{ padding: '12px 18px 2px' }}>Waiting for a reply</div>
            {pendingLinks.map((link) => (
              <div className="property-readonly" key={link.id}>
                <div><b style={{ fontSize: 13.5 }}>{agentById(link.agentId)?.name || 'Agent'}</b><div className="readonly-note">{link.listingIds.map((id) => ownerListings.find((listing) => listing.id === id)?.name || id).join(', ')}</div></div>
                <button className="chip-link" type="button" onClick={() => go('owner-agent-directory')}>View request</button>
              </div>
            ))}
          </div>
        )}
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
                <span className="profile-chat-copy"><b>{a.name}</b><small data-text={`${a.role} · manages ${managed || 'your portfolio'}`} /></span>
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

function OwnerTasksPanel({ context }) {
  const {
    ownerTasks = [], addOwnerTask, updateOwnerTask, completeOwnerTask, removeOwnerTask,
    ownerListings = [], taskAssignees = [], currentOwner, taskSyncMode = 'local', taskSyncError,
  } = context;
  const [title, setTitle] = useState('');
  const [listingId, setListingId] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');
  const [editingId, setEditingId] = useState('');

  const mine = ownerTasks
    .filter((task) => task.ownerId === currentOwner)
    .sort((first, second) => (first.done === second.done ? (second.createdAt || '').localeCompare(first.createdAt || '') : Number(first.done) - Number(second.done)));

  const resetForm = () => {
    setTitle('');
    setListingId('');
    setAssignee('');
    setDue('');
    setEditingId('');
  };

  const submitTask = async (event) => {
    event.preventDefault();
    const taskTitle = title.trim();
    if (!taskTitle) return;
    const listing = ownerListings.find((item) => item.id === listingId);
    const changes = {
      title: taskTitle,
      listingId: listingId || null,
      listingName: listing?.name || null,
      assigneeId: assignee || null,
      dueDate: due || null,
      status: editingId ? (mine.find((task) => task.id === editingId)?.status || 'open') : 'open',
      done: editingId ? Boolean(mine.find((task) => task.id === editingId)?.done) : false,
    };
    const result = editingId
      ? await updateOwnerTask?.(editingId, changes)
      : await addOwnerTask?.(changes);
    if (result) resetForm();
  };

  const startEditing = (task) => {
    setEditingId(task.id);
    setTitle(task.title);
    setListingId(task.listingId || '');
    setAssignee(task.assigneeId || '');
    setDue(task.dueDate || '');
  };

  return (
    <section className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Tasks</h1>
          <div className="page-sub">Create, assign, and track property work with your on-site team.</div>
        </div>
      </div>
      {taskSyncError && <div className="card" role="alert" style={{ padding: 12, marginBottom: 12 }}>{taskSyncError}</div>}
      <form className="card" onSubmit={submitTask} style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <input className="role-select" aria-label="Task title" style={{ flex: '2 1 180px' }} placeholder="Task title" maxLength="200" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <select className="role-select" aria-label="Task property" style={{ flex: '1 1 140px' }} value={listingId} onChange={(e) => setListingId(e.target.value)}>
            <option value="">Property (optional)</option>
            {ownerListings.map((listing) => <option key={listing.id} value={listing.id}>{listing.name}</option>)}
          </select>
          <select className="role-select" aria-label="Assign to on-site staff" style={{ flex: '1 1 160px' }} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Unassigned</option>
            {taskAssignees.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}
          </select>
          <input className="role-select" type="date" aria-label="Task due date" style={{ flex: '0 1 140px' }} value={due} onChange={(e) => setDue(e.target.value)} />
          <button className="btn btn-primary" type="submit">{editingId ? 'Save changes' : '+ Add task'}</button>
          {editingId && <button className="btn btn-ghost" type="button" onClick={resetForm}>Cancel edit</button>}
        </div>
        <p className="readonly-note" style={{ margin: '10px 0 0' }}>
          {taskSyncMode === 'live'
            ? taskAssignees.length
              ? 'Tasks sync live with the assigned staff member. They will receive an in-app notification and can complete assigned work.'
              : 'No field staff accounts are linked yet. Staff must have a Clariva field account to receive assignments.'
            : 'Demo tasks are stored in this browser and are shared between the owner and on-site demo roles.'}
        </p>
      </form>
      <div className="card">
        {mine.length === 0 && <div style={{ padding: 24, textAlign: 'center' }} className="readonly-note">No tasks yet.</div>}
        {mine.map((task) => (
          <div key={task.id} className="property-readonly owner-task-row" style={{ alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, textDecoration: task.done ? 'line-through' : undefined }}>{task.title}</div>
              <div className="readonly-note">{task.listingName || 'No property'} · {task.assigneeName || 'Unassigned'}
                {task.dueDate ? ` · due ${task.dueDate}` : ''} · {task.status || (task.done ? 'done' : 'open')}
              </div>
            </div>
            <div className="owner-task-actions">
              <button className="btn btn-ghost" type="button" onClick={() => startEditing(task)}>Edit</button>
              {!task.done && <button className="btn btn-ghost" type="button" onClick={() => updateOwnerTask?.(task.id, { status: 'in-progress', done: false })}>In progress</button>}
              {!task.done && <button className="btn btn-ghost" type="button" onClick={() => completeOwnerTask?.(task.id)}>Complete</button>}
              <button className="btn btn-ghost" type="button" onClick={() => removeOwnerTask?.(task.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OwnerTasksView({ context }) {
  return <OwnerTasksPanel context={context} />;
}

export function OwnerOnsiteChatView({ context }) {
  const {
    ownerListings = [], onsiteStaff = [], currentOwner, agentById, openProfile,
    ownerOnsiteThreads = [], ownerOnsiteSyncError, ownerOnsiteSyncing,
    ownerOnsiteSyncMode, sendOwnerOnsiteChatMessage,
  } = context;
  const [staffId, setStaffId] = useState(onsiteStaff[0]?.id || '');
  const [listingId, setListingId] = useState(ownerListings[0]?.id || '');
  const [text, setText] = useState('');

  useEffect(() => {
    if (!ownerListings.some((listing) => listing.id === listingId)) {
      setListingId(ownerListings[0]?.id || '');
    }
    if (!onsiteStaff.some((person) => person.id === staffId)) {
      setStaffId(onsiteStaff[0]?.id || '');
    }
  }, [listingId, onsiteStaff, ownerListings, staffId]);
  const activeListing = ownerListings.find((listing) => listing.id === listingId);
  const hostAgent = activeListing ? agentById?.(activeListing.agentId) : null;
  const activeStaff = onsiteStaff.find((person) => person.id === staffId);
  const activeThread = ownerOnsiteThreads.find((thread) => (
    thread.listingId === listingId && thread.ownerId === currentOwner && thread.fieldId === staffId
  ));
  const sortedThreads = ownerOnsiteThreads.filter((thread) => thread.ownerId === currentOwner).sort((first, second) => (
    (second.updatedAt || '').localeCompare(first.updatedAt || '')
  ));
  const send = async (event) => {
    event.preventDefault();
    const sent = await sendOwnerOnsiteChatMessage({
      listingId,
      fieldId: staffId,
      threadId: activeThread?.id,
      text,
    });
    if (sent) setText('');
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">On-site chat</h1>
          <div className="page-sub">Have a direct, property-linked conversation with your on-site team.</div>
        </div>
      </div>
      {ownerOnsiteSyncError && <div className="card" role="alert" style={{ marginBottom: 12, color: 'var(--danger, #b42318)' }}>{ownerOnsiteSyncError}</div>}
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
            <span className="profile-chat-copy"><b>{hostAgent.name}</b><small data-text={`${hostAgent.role} · View host profile`} /></span>
          </button>
        </div>
      )}
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <select className="role-select" aria-label="Chat property" value={listingId} onChange={(event) => setListingId(event.target.value)}>
            {ownerListings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select className="role-select" aria-label="On-site contact" value={staffId} onChange={(event) => setStaffId(event.target.value)}>
            {onsiteStaff.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}
          </select>
          <span className="sync-pill"><span className="sync-dot" />{ownerOnsiteSyncMode === 'live' ? 'Live sync' : 'Demo · this device'}</span>
        </div>
      </div>
      {sortedThreads.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="drawer-label" style={{ padding: '16px 18px 0' }}>Your conversations</div>
          {sortedThreads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              className="dashboard-row"
              onClick={() => { setListingId(thread.listingId); setStaffId(thread.fieldId); }}
            >
              <ProfileAvatar person={{ name: thread.fieldName }} />
              <span className="dashboard-row-copy"><b>{thread.fieldName}</b><small>{thread.listingName}</small></span>
              <span className="thread-preview">{thread.messages.at(-1)?.text || ''}</span>
            </button>
          ))}
        </div>
      )}
      <div className="card">
        <div className="drawer-label" style={{ padding: '16px 18px 0' }}>
          {activeListing?.name || 'Property'} · {activeStaff?.name || 'On-site contact'}
        </div>
        <div className="thread-messages" aria-live="polite">
          {!activeThread?.messages?.length && (
            <div className="readonly-note" style={{ padding: 20, textAlign: 'center' }}>
              {ownerOnsiteSyncing ? 'Loading conversations…' : 'No messages yet. Send a message to start this property conversation.'}
            </div>
          )}
          {(activeThread?.messages || []).map((message) => (
            <div className={`msg ${message.senderRole === 'owner' ? 'mine' : 'them'}`} key={message.id}>
              <b>{message.senderName}</b>: {message.text}
              <div className="readonly-note">{message.createdAt ? new Date(message.createdAt).toLocaleString() : ''}</div>
            </div>
          ))}
        </div>
        <form className="composer" onSubmit={send}>
          <input
            type="text"
            aria-label="On-site message"
            placeholder="Write a message…"
            maxLength={2000}
            value={text}
            onChange={(event) => setText(event.target.value)}
            required
            disabled={!activeListing || !activeStaff}
          />
          <button className="btn btn-primary" type="submit" disabled={!text.trim() || !activeListing || !activeStaff}>Send</button>
        </form>
      </div>
    </div>
  );
}

import FieldTeamView from './FieldTeamView';
import { OwnerPartnersView } from './PartnerViews';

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
    case 'owner-agent-directory': return <OwnerAgentDirectoryView context={context} />;
    case 'owner-partners': return <OwnerPartnersView context={context} />;
    case 'owner-field-team': return <FieldTeamView context={context} />;
    case 'owner-holds': return <OwnerHoldRequestsView context={context} />;
    case 'owner-tasks': return <OwnerTasksView context={context} />;
    case 'owner-onsite-chat': return <OwnerOnsiteChatView context={context} />;
    default: return null;
  }
}
