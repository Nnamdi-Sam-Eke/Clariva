import { formatRate } from '../lib/money';

export default function DashboardView({
  openListingEditor,
  go,
  openGuest,
  openReservation,
  pendingRequests = [],
  listings = [],
  reservations = [],
  conversationThreads = [],
  guestById,
  listingById,
  greetingName = 'there',
  isOperatingAsSubagent = false,
}) {
  const firstName = (greetingName || 'there').split(' ')[0];
  const confirmedStays = reservations.filter((reservation) => reservation.status === 'confirmed');
  const openTasks = reservations.reduce(
    (count, reservation) => count + (reservation.tasks || []).filter((task) => !task.done).length,
    0,
  );
  const unreadMessages = conversationThreads.reduce((count, thread) => count + (thread.unread || 0), 0);
  const priorityRequests = pendingRequests.slice(0, 3);

  return (
    <div className="view active">
      <div className="dashboard-hero agent-dashboard-hero">
        <div className="greeting">
          <div className="dashboard-eyebrow">Operator overview</div>
          <h1>Good morning, {firstName} 👋</h1>
          <div className="date">
            {isOperatingAsSubagent
              ? 'Sub-agent mode enabled — full operator tools for the portfolio.'
              : new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </div>
        </div>
        <div className="quick-actions">
          <button className="btn btn-primary" type="button" onClick={() => openListingEditor()}>+ Add listing</button>
          <button className="btn btn-ghost" type="button" aria-describedby={pendingRequests.length ? 'dashboard-pending-reservations' : undefined} onClick={() => go('reservations')}>
            + Reservation{pendingRequests.length > 0 && <>
              <span className="nav-badge" aria-hidden="true">{pendingRequests.length}</span>
              <span className="sr-only" id="dashboard-pending-reservations">{pendingRequests.length} pending booking requests</span>
            </>}
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => go('inbox')}>Message guest</button>
        </div>
      </div>

      <div className="kpi-row dashboard-metrics">
        <div className="card kpi"><div className="kpi-label">Managed listings</div><div className="kpi-value mono-num">{listings.length}</div><div className="kpi-footnote">Across your portfolio</div></div>
        <div className="card kpi"><div className="kpi-label">Confirmed stays</div><div className="kpi-value mono-num">{confirmedStays.length}</div><div className="kpi-footnote">Active reservations</div></div>
        <div className="card kpi"><div className="kpi-label">Open guest requests</div><div className="kpi-value mono-num">{pendingRequests.length}</div><div className="kpi-footnote">Awaiting a decision</div></div>
        <div className="card kpi"><div className="kpi-label">Unread messages</div><div className="kpi-value mono-num">{unreadMessages}</div><div className="kpi-footnote">{openTasks} open tasks</div></div>
      </div>

      <div className="dashboard-columns">
        <section className="dashboard-panel">
          <div className="dashboard-section-head">
            <div>
              <h2>Needs your attention</h2>
              <p>{pendingRequests.length === 1
                ? '1 guest request needs your attention.'
                : pendingRequests.length > 1
                  ? `${pendingRequests.length} guest requests need your attention.`
                  : 'Requests and work that need a next step.'}</p>
            </div>
            <span className="dashboard-count">{pendingRequests.length + openTasks}</span>
          </div>
          <div className="card dashboard-list">
            {priorityRequests.map((request) => (
              <button className="dashboard-row" key={request.id} type="button" onClick={() => go('reservations')}>
                <span className="dashboard-row-icon is-alert">!</span>
                <span className="dashboard-row-copy">
                  <b>{guestById?.(request.guest)?.name || 'A guest'} requested {listingById?.(request.listing)?.name || 'a listing'}</b>
                  <small>Booking request · needs review</small>
                </span>
                <span className="attn-arrow">→</span>
              </button>
            ))}
            {priorityRequests.length === 0 && (
              <div className="dashboard-empty">
                <span className="dashboard-row-icon">✓</span>
                <div><b>All caught up</b><small>No booking requests are waiting for your decision.</small></div>
              </div>
            )}
            {openTasks > 0 && (
              <button className="dashboard-row" type="button" onClick={() => go('tasks')}>
                <span className="dashboard-row-icon">✓</span>
                <span className="dashboard-row-copy"><b>{openTasks} open task{openTasks === 1 ? '' : 's'}</b><small>Check your task list for due dates and assignments.</small></span>
                <span className="attn-arrow">→</span>
              </button>
            )}
          </div>
        </section>
        <section className="dashboard-panel">
          <div className="dashboard-section-head">
            <div><h2>Portfolio snapshot</h2><p>Your listings at a glance.</p></div>
            <button type="button" className="chip-link" onClick={() => go('listings')}>View all →</button>
          </div>
          <div className="card dashboard-list">
            {listings.slice(0, 4).map((listing) => (
              <button className="dashboard-row" key={listing.id} type="button" onClick={() => go('listings')}>
                <span className="dashboard-property-thumb"><span>⌂</span></span>
                <span className="dashboard-row-copy"><b>{listing.name}</b><small>{listing.type} · {formatRate(listing)}/night</small></span>
                <span className="dashboard-property-stat">{listing.occ}</span>
              </button>
            ))}
            {listings.length === 0 && (
              <div className="dashboard-empty dashboard-empty--cta">
                <div className="dashboard-empty-copy">
                  <b>No listings yet</b>
                  <small>Add your first property to start tracking stays and sharing your catalogue.</small>
                </div>
                <button className="btn btn-primary" type="button" onClick={() => openListingEditor()}>+ Add your first listing</button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
