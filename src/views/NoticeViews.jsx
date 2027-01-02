import { useState } from 'react';
import Icon from '../components/Icon';

export const NOTICE_TYPES = {
  general: 'General note',
  maintenance: 'Repair needed',
  pricing: 'Pricing change',
  block_dates: 'Block dates',
  guest_issue: 'Guest problem',
};

const TYPE_HINTS = {
  general: 'Write your note…',
  maintenance: 'What needs fixing? (e.g. AC not cooling in the master bedroom)',
  pricing: 'What should change? (e.g. raise the weekend rate)',
  block_dates: 'Which dates, and why? (e.g. Dec 20–27, family visit)',
  guest_issue: 'What happened, and what do you need the agent to do?',
};

const STATUS_LABEL = { open: 'Sent', seen: 'Seen', in_progress: 'In progress', done: 'Done' };

function fmtStamp(value, fmtDate) {
  if (!value) return '';
  const day = String(value).slice(0, 10);
  return fmtDate ? fmtDate(day) : day;
}

function StatusPill({ status }) {
  return <span className={`notice-pill notice-${status || 'open'}`}>{STATUS_LABEL[status] || 'Sent'}</span>;
}

function ReplyThread({ notice, role, onReply, authorName }) {
  const [text, setText] = useState('');
  const replies = notice.replies || [];
  const submit = (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    onReply(notice.id, text.trim());
    setText('');
  };
  return (
    <div className="notice-thread">
      {replies.map((reply) => (
        <div className={`notice-reply ${reply.fromRole === role ? 'mine' : ''}`} key={reply.id}>
          <b>{reply.fromRole === role ? 'You' : authorName(reply)}</b>
          <span>{reply.text}</span>
          <small>{String(reply.at || '').slice(0, 10)}</small>
        </div>
      ))}
      <form className="notice-reply-form" onSubmit={submit}>
        <input
          aria-label={`Reply to ${notice.requestType && notice.requestType !== 'general' ? NOTICE_TYPES[notice.requestType] : 'notice'} ${notice.id}`}
          value={text}
          maxLength={1000}
          onChange={(event) => setText(event.target.value)}
          placeholder="Write a reply…"
        />
        <button className="btn btn-ghost" type="submit" disabled={!text.trim()}>Reply</button>
      </form>
    </div>
  );
}

export function OwnerNoticesView({ context }) {
  const {
    agentById, currentOwner, fmtDate, notices, ownerAgents, ownerListings,
    sendOwnerNotice, noticeTarget, setNoticeTarget, listingById, replyNotice, updateNotice, go,
  } = context;
  const [requestType, setRequestType] = useState('general');
  const [listingId, setListingId] = useState(ownerListings[0]?.id || '');
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [sendError, setSendError] = useState('');
  const [tab, setTab] = useState('open');

  const mine = [...notices]
    .filter((notice) => notice.ownerId === currentOwner)
    .sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)));
  const manual = mine.filter((notice) => notice.kind !== 'listing-change');
  const automatic = mine.filter((notice) => notice.kind === 'listing-change');
  const visible = manual.filter((notice) => (tab === 'done' ? notice.status === 'done' : notice.status !== 'done'));
  const openCount = manual.filter((notice) => notice.status !== 'done').length;

  const handleSend = (event) => {
    if (event?.preventDefault) event.preventDefault();
    setSendError('');
    if (!text.trim()) {
      setSendError('Type a note first.');
      return;
    }
    const ok = sendOwnerNotice({ target: noticeTarget, text, requestType, listingId: listingId || null, urgent });
    if (ok === false) {
      setSendError('Could not send. Try again.');
      return;
    }
    setText('');
    setUrgent(false);
    setJustSent(true);
    window.setTimeout(() => setJustSent(false), 4000);
  };

  const noAgent = ownerAgents.length === 0;

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notices</h1>
          <div className="page-sub">
            Send an important message to the agent managing your property. Notices go to agents only.
          </div>
        </div>
        {go && (
          <button type="button" className="btn btn-ghost" onClick={() => go('owner-scheduled')}>
            Scheduled messages
          </button>
        )}
      </div>

      {noAgent && (
        <div className="notice-empty-agent card">
          <b>No agent is connected to your properties yet.</b>
          <span>Notices are delivered to your managing agent. Find an agent first and ask them to manage your properties.</span>
          <button className="btn btn-primary" type="button" onClick={() => go('owner-agent-directory')}>Find an agent</button>
        </div>
      )}

      <form className="card" style={{ padding: '16px 18px', marginBottom: '16px' }} onSubmit={handleSend}>
        <div className="drawer-label" style={{ marginBottom: '8px' }}>New notice</div>
        <label className="sr-only" htmlFor="notice-type">Notice topic</label>
        <select className="role-select" id="notice-type" name="notice-type" value={requestType} onChange={(event) => setRequestType(event.target.value)} style={{ width: '100%', marginBottom: '8px' }}>
          {Object.entries(NOTICE_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label className="sr-only" htmlFor="notice-listing">Property</label>
        <select className="role-select" id="notice-listing" name="notice-listing" value={listingId} onChange={(event) => setListingId(event.target.value)} style={{ width: '100%', marginBottom: '8px' }}>
          <option value="">All / unspecified property</option>
          {ownerListings.map((listing) => <option key={listing.id} value={listing.id}>{listing.name}</option>)}
        </select>
        <label className="sr-only" htmlFor="notice-target">Send notice to</label>
        <select className="role-select" id="notice-target" name="notice-target" value={noticeTarget} onChange={(event) => setNoticeTarget(event.target.value)} style={{ width: '100%', marginBottom: '8px' }}>
          <option value="all">All agents</option>
          {ownerAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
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
          onChange={(event) => setText(event.target.value)}
          placeholder={TYPE_HINTS[requestType]}
          style={{ width: '100%', minHeight: '70px', border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontFamily: 'inherit', fontSize: '13.5px', resize: 'vertical' }}
        />
        <div className="notice-compose-foot">
          <label className="notice-urgent">
            <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} /> Mark as urgent
          </label>
          <span className="readonly-note">{text.length}/2000</span>
          {sendError && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{sendError}</div>}
          <button className="btn btn-primary" type="submit" disabled={!text.trim()}>{justSent ? 'Sent!' : 'Send'}</button>
        </div>
        {justSent && (
          <div style={{ background: 'var(--success-soft)', border: '1px solid var(--success)', borderRadius: 8, padding: 10, fontSize: 13, marginTop: 8 }}>
            Notice sent to {noticeTarget === 'all' ? 'all your agents' : 'your selected agent'}.
          </div>
        )}
      </form>

      <div className="notice-tabs" role="tablist" aria-label="Notice status">
        <button type="button" role="tab" aria-selected={tab === 'open'} className={tab === 'open' ? 'active' : ''} onClick={() => setTab('open')}>Open <span>{openCount}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'active' : ''} onClick={() => setTab('done')}>Resolved <span>{manual.length - openCount}</span></button>
      </div>

      <div className="notice-list">
        {visible.length === 0 && <div className="card notice-none">{tab === 'open' ? 'No open notices. Anything you send will appear here with its progress.' : 'Nothing resolved yet.'}</div>}
        {visible.map((notice) => {
          const listing = notice.listingId ? listingById(notice.listingId) : null;
          const agentName = notice.agentId === 'all' ? 'all agents' : agentById(notice.agentId)?.name || 'your agent';
          return (
            <article className={`card notice-card${notice.urgent ? ' urgent' : ''}`} key={notice.id}>
              <header>
                <div>
                  <b>{notice.requestType && notice.requestType !== 'general' ? NOTICE_TYPES[notice.requestType] : 'Note'}</b>
                  {notice.urgent && <span className="notice-pill notice-urgent-pill">Urgent</span>}
                  <small>to {agentName}{listing ? ` · ${listing.name}` : ''} · {fmtStamp(notice.createdAt || notice.date, fmtDate)}</small>
                </div>
                <StatusPill status={notice.status} />
              </header>
              <p>{notice.text}</p>
              <ReplyThread notice={notice} role="owner" onReply={replyNotice} authorName={(reply) => agentById(reply.fromId)?.name || 'Agent'} />
              <footer>
                {notice.status === 'done'
                  ? <button className="chip-link" type="button" onClick={() => updateNotice(notice.id, { status: 'open' })}>Reopen</button>
                  : <button className="chip-link" type="button" onClick={() => updateNotice(notice.id, { status: 'done' })}>Mark resolved</button>}
              </footer>
            </article>
          );
        })}
      </div>

      {tab === 'open' && automatic.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="drawer-label" style={{ padding: '14px 18px 0' }}>Automatic updates sent to your agents</div>
          <div className="readonly-note" style={{ padding: '4px 18px 8px' }}>Whenever you change a listing, every agent connected to you is told what changed.</div>
          {automatic.slice(0, 6).map((notice) => (
            <div className="property-readonly" key={notice.id} style={{ alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{listingById(notice.listingId)?.name || 'Listing'}</div>
                <div style={{ fontSize: 13 }}>{notice.text}</div>
              </div>
              <div className="readonly-note">{fmtStamp(notice.createdAt || notice.date, fmtDate)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AgentNoticesView({ context }) {
  const {
    fmtDate, ownerById, listingById, receivedNoticesForAgent, updateNotice, replyNotice, markNoticesRead, openListing, agentById, go,
  } = context;
  const [tab, setTab] = useState('attention');

  const all = [...receivedNoticesForAgent].sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)));
  const manual = all.filter((notice) => notice.kind !== 'listing-change');
  const automatic = all.filter((notice) => notice.kind === 'listing-change');
  const attention = manual.filter((notice) => notice.status !== 'done');
  const done = manual.filter((notice) => notice.status === 'done');
  const unreadIds = all.filter((notice) => !notice.readByAgent).map((notice) => notice.id);
  const list = tab === 'attention' ? attention : tab === 'auto' ? automatic : done;

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notices</h1>
          <div className="page-sub">Important messages and requests from owners of homes you manage.</div>
        </div>
        <div className="head-actions">
          {go && (
            <button type="button" className="btn btn-ghost" onClick={() => go('agent-scheduled')}>
              Scheduled messages
            </button>
          )}
          {unreadIds.length > 0 && <button className="btn btn-ghost" type="button" onClick={() => markNoticesRead(unreadIds)}>Mark all read ({unreadIds.length})</button>}
        </div>
      </div>

      <div className="notice-tabs" role="tablist" aria-label="Notice groups">
        <button type="button" role="tab" aria-selected={tab === 'attention'} className={tab === 'attention' ? 'active' : ''} onClick={() => setTab('attention')}>From owners <span>{attention.length}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'auto'} className={tab === 'auto' ? 'active' : ''} onClick={() => setTab('auto')}>Auto updates <span>{automatic.length}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'active' : ''} onClick={() => setTab('done')}>Done <span>{done.length}</span></button>
      </div>

      <div className="notice-list">
        {list.length === 0 && (
          <div className="card notice-none">
            {tab === 'auto' ? 'No listing changes yet. When a connected owner edits a listing, you will be told here automatically.' : tab === 'done' ? 'Nothing marked done yet.' : 'No notices yet.'}
          </div>
        )}
        {list.map((notice) => {
          const listing = notice.listingId ? listingById(notice.listingId) : null;
          const isAuto = notice.kind === 'listing-change';
          return (
            <article className={`card notice-card${notice.urgent ? ' urgent' : ''}${notice.readByAgent ? '' : ' unread'}`} key={notice.id}>
              <header>
                <div>
                  {!notice.readByAgent && <span className="notice-dot" aria-label="Unread" />}
                  <b>
                    {ownerById(notice.ownerId)?.name || 'Owner'}
                    {notice.agentId === 'all' ? ' · to all agents' : ''}
                    {!isAuto && notice.requestType && notice.requestType !== 'general' ? ` · ${notice.requestType.replace('_', ' ')}` : ''}
                  </b>
                  {isAuto && <span className="notice-pill notice-auto"><Icon name="layers" /> Automatic</span>}
                  {notice.urgent && <span className="notice-pill notice-urgent-pill">Urgent</span>}
                  <small>{listing ? `${listing.name} · ` : ''}{fmtStamp(notice.createdAt || notice.date, fmtDate)}</small>
                </div>
                {!isAuto && <StatusPill status={notice.status} />}
              </header>
              <p>{notice.text}</p>
              {isAuto && (notice.changes || []).length > 0 && (
                <ul className="notice-changes">
                  {notice.changes.map((change, index) => <li key={`${change.field}-${index}`}>{change.summary}</li>)}
                </ul>
              )}
              {!isAuto && <ReplyThread notice={notice} role="agent" onReply={replyNotice} authorName={(reply) => (reply.fromRole === 'owner' ? ownerById(notice.ownerId)?.name || 'Owner' : agentById(reply.fromId)?.name || 'Agent')} />}
              <footer>
                {listing && <button className="chip-link" type="button" onClick={() => openListing(listing.id)}>View listing</button>}
                {!notice.readByAgent && <button className="chip-link" type="button" onClick={() => markNoticesRead([notice.id])}>Mark read</button>}
                {!isAuto && notice.status !== 'in_progress' && notice.status !== 'done' && (
                  <button className="chip-link" type="button" onClick={() => updateNotice(notice.id, { status: 'in_progress', readByAgent: true })}>Start</button>
                )}
                {!isAuto && notice.status !== 'done' && (
                  <button className="chip-link" type="button" onClick={() => updateNotice(notice.id, { status: 'done', readByAgent: true })}>Mark done</button>
                )}
                {!isAuto && notice.status === 'done' && (
                  <button className="chip-link" type="button" onClick={() => updateNotice(notice.id, { status: 'open' })}>Reopen</button>
                )}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
