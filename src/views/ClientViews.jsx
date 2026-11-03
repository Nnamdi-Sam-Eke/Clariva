import { useState } from 'react';
import Icon from '../components/Icon';
import ProfileAvatar from '../components/ProfileAvatar';
import ListingCatalogue from '../components/ListingCatalogue';

function ClientNotificationList({ notifications = [], markClientNotificationRead }) {
  if (!notifications.length) return null;
  const unreadCount = notifications.filter((notification) => !notification.read).length;
  return (
    <section className="attention client-notifications" aria-labelledby="client-notifications-heading">
      <div className="client-notifications-head">
        <div>
          <div className="dashboard-eyebrow">Trip updates</div>
          <h2 id="client-notifications-heading">Booking updates</h2>
        </div>
        {unreadCount > 0 && <span className="client-notification-count">{unreadCount} new</span>}
      </div>
      <div className="card client-notification-list">
        {notifications.map((notification) => (
          <article className={`client-notification${notification.read ? '' : ' unread'}`} key={notification.id}>
            <span className={`client-notification-icon${notification.read ? '' : ' is-unread'}`} aria-hidden="true">
              {notification.read ? '✓' : '!'}
            </span>
            <div className="client-notification-content">
              <p>{notification.message}</p>
              <time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
            </div>
            {!notification.read && <button
              type="button"
              className="btn btn-ghost"
              onClick={() => markClientNotificationRead(notification.id)}
            >Mark as read</button>}
          </article>
        ))}
      </div>
    </section>
  );
}

function ClientStayCard({ reservation, listing, fmtDate, dayIndex, go, openListing, requestClientReservationAction, reviews, submitStayReview }) {
  const [requestType, setRequestType] = useState('');
  const [isReviewFormOpen, setIsReviewFormOpen] = useState(false);
  const isUpcoming = reservation.out >= new Date().toISOString().slice(0, 10);
  const canManage = reservation.status === 'confirmed'
    && isUpcoming
    && reservation.clientAction?.status !== 'pending';
  const isPastStay = reservation.out < new Date().toISOString().slice(0, 10);
  const nights = Math.max(0, dayIndex(reservation.out) - dayIndex(reservation.in));
  const action = reservation.clientAction;
  const review = reviews.find((item) => item.reservationId === reservation.id);
  const checkInDate = new Date(`${reservation.in}T00:00:00`);
  const tomorrow = new Date();
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const guideAvailable = reservation.status === 'confirmed'
    && reservation.out >= new Date().toISOString().slice(0, 10)
    && checkInDate <= tomorrow;
  const statusLabel = {
    pending: 'Pending confirmation',
    confirmed: 'Confirmed',
    rejected: 'Request declined',
    cancelled: 'Cancelled',
  }[reservation.status] || reservation.status;

  const submitRequest = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const request = requestType === 'date-change'
      ? { type: 'date-change', in: String(formData.get('new-check-in') || ''), out: String(formData.get('new-check-out') || '') }
      : { type: 'cancellation' };
    if (requestClientReservationAction(reservation.id, request)) setRequestType('');
  };

  const sendReview = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const submitted = submitStayReview(
      reservation.id,
      Number(formData.get('rating')),
      String(formData.get('comment') || ''),
    );
    if (submitted) setIsReviewFormOpen(false);
  };

  return (
    <article className="card client-stay-card">
      <div className="client-stay-head">
        <div className="client-stay-primary">
          <div className="eyebrow">{reservation.status === 'pending' ? 'BOOKING REQUEST' : reservation.status === 'rejected' ? 'REQUEST DECLINED' : reservation.status === 'confirmed' && reservation.dateReserved ? 'CONFIRMED STAY' : 'STAY'}</div>
          <button className="chip-link listing-name" type="button" onClick={() => openListing(listing?.id)}>{listing?.name || 'Listing'}</button>
          <div className="client-stay-dates">{fmtDate(reservation.in)} → {fmtDate(reservation.out)} · {nights} nights · {reservation.guestCount || 1} guest{reservation.guestCount === 1 ? '' : 's'}</div>
        </div>
        <span className={`pill pill-${reservation.status}`}>{statusLabel}</span>
      </div>
      <div className="client-stay-meta">
        <span className="client-stay-meta-item"><small>Reservation</small><b className="mono">{reservation.id}</b></span>
        <span className="client-stay-meta-item"><small>Payment</small><b>${reservation.paid.toLocaleString()} · {reservation.paidStatus}</b></span>
        {reservation.status === 'confirmed' && reservation.dateReserved && <span className="client-stay-meta-item"><small>Digital door code</small><b className="mono">{(2000 + parseInt(reservation.id.slice(-2), 10)).toString().slice(0, 4)}</b></span>}
      </div>
      {reservation.status === 'confirmed' && reservation.dateReserved && <p className="client-stay-note">Confirmed by your agent.</p>}
      {reservation.request && reservation.request !== '—' && <p className="client-stay-note">{reservation.request}</p>}
      {reservation.status === 'confirmed' && isUpcoming && (
        <details className="guest-guide">
          <summary>Guest guide</summary>
          {guideAvailable
            ? <div className="guest-guide-content">
              <p><b>Stay</b><br />{fmtDate(reservation.in)} → {fmtDate(reservation.out)} · {nights} nights</p>
              {listing?.guestGuide?.checkIn && <p><b>Check-in</b><br />{listing.guestGuide.checkIn}</p>}
              {listing?.guestGuide?.checkOut && <p><b>Check-out</b><br />{listing.guestGuide.checkOut}</p>}
              {listing?.guestGuide?.wifiName && <p><b>Wi-Fi network</b><br />{listing.guestGuide.wifiName}</p>}
              {listing?.guestGuide?.wifiPassword && <p><b>Wi-Fi password</b><br /><span className="mono">{listing.guestGuide.wifiPassword}</span></p>}
              {listing?.guestGuide?.instructions && <p><b>Arrival & access</b><br />{listing.guestGuide.instructions}</p>}
              {listing?.guestGuide?.houseRules && <p><b>House rules</b><br />{listing.guestGuide.houseRules}</p>}
              {listing?.guestGuide?.localTips && <p><b>Local tips</b><br />{listing.guestGuide.localTips}</p>}
              {!Object.values(listing?.guestGuide || {}).some(Boolean) && <p>Your host has not added guide details yet.</p>}
            </div>
            : <p className="readonly-note">Check-in and access details will be available from the day before your confirmed stay.</p>}
        </details>
      )}
      {action && (
        <div className={`client-action-status ${action.status}`} role={action.status === 'pending' ? 'status' : undefined}>
          {action.type === 'cancellation'
            ? action.status === 'pending' ? 'Cancellation request awaiting agent review.' : action.status === 'approved' ? 'Cancellation approved.' : 'Cancellation request was not approved.'
            : null}
          {action.type === 'date-change' && (
            action.status === 'pending'
              ? `Date change requested: ${fmtDate(action.in)} to ${fmtDate(action.out)}. Awaiting agent review.`
              : action.status === 'approved'
                ? `Date change approved: ${fmtDate(reservation.in)} to ${fmtDate(reservation.out)}.`
                : `Date change request for ${fmtDate(action.in)} to ${fmtDate(action.out)} was not approved.`
          )}
        </div>
      )}
      {canManage && (
        <div className="client-stay-actions">
          {!requestType && <>
            <button className="btn btn-ghost" type="button" onClick={() => setRequestType('date-change')}>Request date change</button>
            <button className="btn btn-ghost" type="button" onClick={() => setRequestType('cancellation')}>Request cancellation</button>
          </>}
          {requestType && <form className="stay-change-form" onSubmit={submitRequest}>
            {requestType === 'date-change' ? <>
              <label htmlFor={`new-check-in-${reservation.id}`}>New check-in</label>
              <input id={`new-check-in-${reservation.id}`} name="new-check-in" type="date" min={new Date().toISOString().slice(0, 10)} defaultValue={reservation.in} required />
              <label htmlFor={`new-check-out-${reservation.id}`}>New check-out</label>
              <input id={`new-check-out-${reservation.id}`} name="new-check-out" type="date" min={new Date().toISOString().slice(0, 10)} defaultValue={reservation.out} required />
              <button className="btn btn-primary" type="submit">Send date change request</button>
            </> : <>
              <p>Ask your agent to cancel this stay? The booking remains active until the request is reviewed.</p>
              <button className="btn btn-primary" type="submit">Send cancellation request</button>
            </>}
            <button className="btn btn-ghost" type="button" onClick={() => setRequestType('')}>Keep current dates</button>
          </form>}
        </div>
      )}
      {reservation.status === 'confirmed' && <div className="stay-actions">
        <button className="btn btn-ghost" type="button" onClick={() => go('client-messages')}>Message your agent</button>
      </div>}
      {isPastStay && (review
        ? <div className="stay-review"><b>Your review · {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</b><p>{review.comment}</p></div>
        : reservation.status === 'confirmed' && <div className="stay-review-actions">
          {!isReviewFormOpen
            ? <button className="btn btn-ghost" type="button" onClick={() => setIsReviewFormOpen(true)}>Leave a review</button>
            : <form className="stay-review-form" onSubmit={sendReview}>
              <label htmlFor={`stay-rating-${reservation.id}`}>Your rating</label>
              <select id={`stay-rating-${reservation.id}`} name="rating" defaultValue="5" required>
                <option value="5">5 stars — Excellent</option>
                <option value="4">4 stars — Very good</option>
                <option value="3">3 stars — Good</option>
                <option value="2">2 stars — Fair</option>
                <option value="1">1 star — Poor</option>
              </select>
              <label htmlFor={`stay-review-${reservation.id}`}>Your review</label>
              <textarea id={`stay-review-${reservation.id}`} name="comment" maxLength="1000" rows="3" required />
              <button className="btn btn-primary" type="submit">Submit review</button>
              <button className="btn btn-ghost" type="button" onClick={() => setIsReviewFormOpen(false)}>Cancel</button>
            </form>}
        </div>)}
    </article>
  );
}

export function ClientBookingView({ context }) {
  const {
    RESERVATIONS, currentGuestClient, dayIndex, fmtDate, go, listingById, openListing,
    requestClientReservationAction,
    reviews = [], submitStayReview,
  } = context;
  const stays = RESERVATIONS
    .filter((reservation) => reservation.guest === currentGuestClient)
    .sort((first, second) => first.in.localeCompare(second.in));
  const today = new Date().toISOString().slice(0, 10);
  const upcomingStays = stays.filter((reservation) => reservation.out >= today);
  const pastStays = stays.filter((reservation) => reservation.out < today);
  const pendingRequests = stays.filter((reservation) => reservation.status === 'pending').length;
  const confirmedUpcoming = upcomingStays.filter((reservation) => reservation.status === 'confirmed');
  const [upcomingExpanded, setUpcomingExpanded] = useState(true);
  const [pastExpanded, setPastExpanded] = useState(true);

  return (
    <div className="view active">
      <div className="dashboard-hero client-dashboard-hero">
        <div>
          <div className="dashboard-eyebrow">Guest dashboard</div>
          <h1 className="page-title">My stays</h1>
          <div className="page-sub">Review upcoming and past bookings, or ask your agent to change or cancel a confirmed stay.</div>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => go('client-explore')}>Explore stays</button>
      </div>
      <div className="kpi-row dashboard-metrics client-dashboard-metrics">
        <div className="card kpi"><div className="kpi-label">Upcoming stays</div><div className="kpi-value mono-num">{confirmedUpcoming.length}</div><div className="kpi-footnote">Confirmed and coming up</div></div>
        <div className="card kpi"><div className="kpi-label">Booking requests</div><div className="kpi-value mono-num">{pendingRequests}</div><div className="kpi-footnote">Waiting for confirmation</div></div>
        <div className="card kpi"><div className="kpi-label">Past stays</div><div className="kpi-value mono-num">{pastStays.length}</div><div className="kpi-footnote">Your trip history</div></div>
      </div>
      <section className="client-stay-section" aria-labelledby="upcoming-stays-heading">
        <div className="dashboard-section-head">
          <div className="client-stay-section-title"><h2 id="upcoming-stays-heading">Upcoming stays</h2><p>Your next trips and booking requests.</p></div>
          <span className="client-stay-count">{upcomingStays.length}</span>
          <button
            type="button"
            className="client-stay-collapse"
            aria-expanded={upcomingExpanded}
            aria-controls="upcoming-stays-content"
            onClick={() => setUpcomingExpanded((expanded) => !expanded)}
          >{upcomingExpanded ? 'Hide' : 'Show'} <span aria-hidden="true">{upcomingExpanded ? '⌃' : '⌄'}</span></button>
          <button type="button" className="chip-link" onClick={() => go('client-calendar')}>Open calendar →</button>
        </div>
        {upcomingExpanded && <div id="upcoming-stays-content">
          {upcomingStays.length
            ? <div className="client-stay-list">{upcomingStays.map((reservation) => (
            <ClientStayCard
              key={reservation.id}
              reservation={reservation}
              listing={listingById(reservation.listing)}
              fmtDate={fmtDate}
              dayIndex={dayIndex}
              go={go}
              openListing={openListing}
              requestClientReservationAction={requestClientReservationAction}
              reviews={reviews}
              submitStayReview={submitStayReview}
            />
          ))}</div>
            : <div className="card empty-notifications">No upcoming stays yet — browse Explore Stays to book one.</div>}
        </div>}
      </section>
      <section className="client-stay-section" aria-labelledby="past-stays-heading">
        <div className="dashboard-section-head">
          <div className="client-stay-section-title"><h2 id="past-stays-heading">Past stays</h2><p>Places you’ve already visited.</p></div>
          <span className="client-stay-count">{pastStays.length}</span>
          <button
            type="button"
            className="client-stay-collapse"
            aria-expanded={pastExpanded}
            aria-controls="past-stays-content"
            onClick={() => setPastExpanded((expanded) => !expanded)}
          >{pastExpanded ? 'Hide' : 'Show'} <span aria-hidden="true">{pastExpanded ? '⌃' : '⌄'}</span></button>
        </div>
        {pastExpanded && <div id="past-stays-content">
          {pastStays.length
            ? <div className="client-stay-list">{pastStays.map((reservation) => (
            <ClientStayCard
              key={reservation.id}
              reservation={reservation}
              listing={listingById(reservation.listing)}
              fmtDate={fmtDate}
              dayIndex={dayIndex}
              go={go}
              openListing={openListing}
              requestClientReservationAction={requestClientReservationAction}
              reviews={reviews}
              submitStayReview={submitStayReview}
            />
          ))}</div>
            : <div className="card empty-notifications">Your completed stays will appear here.</div>}
        </div>}
      </section>
    </div>
  );
}

export function ClientNotificationsView({ context }) {
    const { clientNotifications, markClientNotificationRead } = context;
    return (
      <div className="view active">
        <div className="page-head">
          <div>
            <h1 className="page-title">Notifications</h1>
            <div className="page-sub">Updates about your booking requests are saved in this browser.</div>
          </div>
        </div>
        {clientNotifications.length
          ? <ClientNotificationList notifications={clientNotifications} markClientNotificationRead={markClientNotificationRead} />
          : <div className="card empty-notifications">No booking updates yet. You’ll see a notification here when your request is accepted or rejected.</div>}
      </div>
    );
}

export function ClientMessagesView({ context }) {
  const { AGENTS, CAL_START, GUESTS, INBOX_THREADS, RESERVATIONS, activeThreadGuest, agentById, agentListings, agentOwners, currentAgent, currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go, guestById, listingById, listings, notices, openGuest, openGuestThread, openListing, openListingEditor, openReservation, ownerAgents, ownerById, ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent, sendOwnerNotice, setActiveThreadGuest, conversations, sendMessage, conversationSyncError, conversationSyncing, chatSyncMode, openProfile } = context;
  

    const g = guestById(currentGuestClient);
    const conversation = conversations.find((item) => item.guest === currentGuestClient);
    const messages = conversation?.messages || [];
    const reservation = RESERVATIONS.find((item) => item.guest === currentGuestClient);
    const listing = reservation ? listingById(reservation.listing) : null;
    const agentId = conversation?.agentId || reservation?.agentId || listing?.agentId;
    const agent = AGENTS.find((item) => item.id === agentId)
      || (agentId ? { id: agentId, name: conversation?.agentName || 'Your agent', role: 'Host' } : null);
    const handleSubmit = async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = new FormData(form).get('message');
      if (await sendMessage(currentGuestClient, String(message || ''))) form.reset();
    };

    return (
      <div className="view active">
        <div className="page-head"><div><h1 className="page-title">Messages</h1><div className="page-sub">{agent ? `Your conversation with ${agent.name}, your agent` : 'Your conversation with your agent'} — just your thread, not the owner or the shared inbox.</div></div></div>
        {conversationSyncError && <div className="card" role="alert" style={{ marginBottom: 12, color: 'var(--danger, #b42318)' }}>{conversationSyncError}</div>}
        <div className="card" style={{ height: '480px', display: 'flex', flexDirection: 'column' }}>
          <div className="thread-header">
            {agent ? (
              <button
                type="button"
                className="profile-chat-link"
                aria-label={`View ${agent.name}'s profile`}
                onClick={() => openProfile('agent', agent.id, agent)}
              >
                <ProfileAvatar person={agent} />
                <span>{agent.name}</span>
              </button>
            ) : <span style={{ fontWeight: 600, fontSize: '14px' }}>{conversation?.agentName || 'Your agent'}</span>}
            <span style={{ marginLeft: 'auto' }} className="sync-pill"><span className="sync-dot" />{chatSyncMode === 'live' ? 'Live sync' : 'Demo · this device'}</span>
          </div>
          <div className="thread-messages" style={{ flex: 1 }} aria-live="polite">
            {messages.length === 0 && <div className="thread-preview">{conversationSyncing ? 'Loading messages…' : 'Your messages with your agent will appear here.'}</div>}
            {messages.map((message) => (
              <div className={`msg ${message.sender === 'guest' ? 'mine' : 'them'}`} key={message.id}>{message.text}</div>
            ))}
          </div>
          <form className="composer" onSubmit={handleSubmit}>
            <input type="text" name="message" aria-label="Write a message" placeholder="Write a message…" maxLength="2000" />
            <button className="btn btn-primary" type="submit">Send</button>
          </form>
        </div>
      </div>
    );
  
}

export function ClientExploreView({ context }) {
  const {
    listings, reservations = [], openListing, toggleBookmark, isBookmarked, startBookingRequest,
  } = context;
  return (
    <ListingCatalogue
      listings={listings}
      reservations={reservations}
      onOpenListing={openListing}
      onBookmark={toggleBookmark}
      onBookNow={startBookingRequest}
      isBookmarked={isBookmarked}
      title="Explore stays"
      subtitle="Airbnb-style catalogue — filter by location, price, dates, and type. Save places for later."
    />
  );
}

export function ClientSavedView({ context }) {
  const {
    listings, openListing, toggleBookmark, isBookmarked, bookmarks = [], go, startBookingRequest,
  } = context;
  const saved = listings.filter((l) => bookmarks.includes(l.id));
  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Saved listings</h1>
          <div className="page-sub">Places you bookmarked from Explore or a shared catalogue. Bookmarks stay on this device (and in your account when signed in).</div>
        </div>
        <button className="btn btn-ghost" type="button" onClick={() => go('client-explore')}>Browse more</button>
      </div>
      {saved.length === 0 ? (
        <div className="card" style={{ padding: 24, textAlign: 'center' }}>
          No saved listings yet. Open Explore Stays and tap ☆ Save on a card.
        </div>
      ) : (
        <div className="explore-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
          {saved.map((l) => (
            <div key={l.id} className="card listing-card" style={{ padding: 12 }}>
              <button className="chip-link" type="button" onClick={() => openListing(l.id)} style={{ fontWeight: 600, fontSize: 15 }}>{l.name}</button>
              <div className="readonly-note">{l.type} · ${l.rate}/night</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" type="button" onClick={() => openListing(l.id)}>Book now</button>
                <button className="btn btn-ghost" type="button" onClick={() => toggleBookmark(l.id)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ClientViews({ view, context }) {
  switch (view) {
    case 'client-booking': return <ClientBookingView context={context} />;
    case 'client-notifications': return <ClientNotificationsView context={context} />;
    case 'client-messages': return <ClientMessagesView context={context} />;
    case 'client-explore': return <ClientExploreView context={context} />;
    case 'client-saved': return <ClientSavedView context={context} />;
    default: return null;
  }
}
