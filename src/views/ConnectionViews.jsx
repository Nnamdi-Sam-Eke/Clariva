import { useMemo, useState } from 'react';
import { formatRate } from '../lib/money';
import Icon from '../components/Icon';
import ProfileAvatar from '../components/ProfileAvatar';
import PropertyPhoto from '../components/PropertyPhoto';

const LINK_STATUS = { pending: 'Waiting for reply', active: 'Connected', declined: 'Declined', ended: 'Cancelled' };

function Modal({ titleId, title, onClose, children }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="drawer-backdrop"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 80 }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="card" style={{ width: 'min(480px, 94vw)', maxHeight: '90vh', overflow: 'auto', padding: 24, boxShadow: '0 12px 40px rgba(0,0,0,0.18)' }}>
        <h2 id={titleId} style={{ margin: '0 0 8px', fontSize: 18 }}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Owner → picks an agent, chooses which properties, sends a manage request. */
function ManageRequestModal({ agent, isSelf, ownerListings, links, currentOwner, agentById, onClose, onSubmit }) {
  const pendingWithThisAgent = new Set(
    links.filter((link) => link.ownerId === currentOwner && link.agentId === agent.id && link.status === 'pending').flatMap((link) => link.listingIds),
  );
  const eligible = ownerListings.filter((listing) => listing.agentId !== agent.id && !pendingWithThisAgent.has(listing.id));
  const [selected, setSelected] = useState(() => eligible.filter((listing) => !listing.agentId).map((listing) => listing.id));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const toggle = (id) => setSelected((previous) => (previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]));
  const submit = (event) => {
    event.preventDefault();
    if (!selected.length) {
      setError('Choose at least one property.');
      return;
    }
    onSubmit({ agentId: agent.id, listingIds: selected, message });
  };

  return (
    <Modal titleId="manage-request-title" title={isSelf ? 'Manage properties yourself' : `Ask ${agent.name} to manage`} onClose={onClose}>
      <p className="readonly-note" style={{ marginBottom: 14 }}>
        {isSelf
          ? 'Your sub-agent will manage these properties straight away. You will appear to guests as a normal agent.'
          : `${agent.name} will be notified and can accept or decline. Once they accept, they manage the properties you pick and are told whenever you change them.`}
      </p>
      <form onSubmit={submit}>
        {eligible.length === 0 ? (
          <div className="readonly-note" style={{ padding: '12px 0' }}>All your properties are already with {agent.name} or waiting for their reply.</div>
        ) : (
          <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px', display: 'grid', gap: 8 }}>
            <legend className="drawer-label" style={{ marginBottom: 6 }}>Properties to manage</legend>
            {eligible.map((listing) => (
              <label key={listing.id} className="manage-pick">
                <input type="checkbox" checked={selected.includes(listing.id)} onChange={() => toggle(listing.id)} />
                <span className="manage-pick-photo"><PropertyPhoto listing={listing} /></span>
                <span>
                  <b>{listing.name}</b>
                  <small>{listing.type} · {listing.agentId ? `now with ${agentById(listing.agentId)?.name || 'another agent'}` : 'no agent yet'}</small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {!isSelf && (
          <>
            <label className="drawer-label" htmlFor="manage-message">Message (optional)</label>
            <textarea
              id="manage-message"
              value={message}
              maxLength={500}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Tell the agent what you expect, e.g. weekend turnovers and guest messaging."
              style={{ width: '100%', minHeight: 70, border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', font: 'inherit', fontSize: 13.5, resize: 'vertical' }}
            />
          </>
        )}
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 8 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" type="submit" disabled={!eligible.length}>{isSelf ? 'Assign to my sub-agent' : 'Send request'}</button>
        </div>
      </form>
    </Modal>
  );
}

import { summarizeReviews } from '../lib/agentReviews';

export function OwnerAgentDirectoryView({ context }) {
  const {
    AGENTS, agentById, agentLinks, cancelAgentLink, currentOwner, go, listings, openProfile, ownerListings,
    requestAgentManagement, assignToOwnSubagent, setNoticeTarget, subagents, fmtDate, agentReviews = [],
  } = context;
  const ratingOf = (agentId) => summarizeReviews(agentReviews, agentId);
  const [query, setQuery] = useState('');
  const [modalAgent, setModalAgent] = useState(null);

  const ownSubagent = (subagents || []).find((item) => item.linkedOwnerId === currentOwner) || null;
  const directory = AGENTS.filter((agent) => !(agent.isSubagent && agent.linkedOwnerId === currentOwner));
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    return directory.filter((agent) => !text || `${agent.name} ${agent.role || ''} ${agent.location || ''}`.toLowerCase().includes(text));
  }, [directory, query]);

  const myLinks = agentLinks.filter((link) => link.ownerId === currentOwner).sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)));

  const stats = (agentId) => {
    const managing = listings.filter((listing) => listing.agentId === agentId);
    const owners = new Set(managing.map((listing) => listing.ownerId).filter(Boolean));
    return { properties: managing.length, owners: owners.size };
  };
  const connectedWith = (agentId) => ownerListings.some((listing) => listing.agentId === agentId)
    || agentLinks.some((link) => link.ownerId === currentOwner && link.agentId === agentId && link.status === 'active');
  const hasPending = (agentId) => agentLinks.some((link) => link.ownerId === currentOwner && link.agentId === agentId && link.status === 'pending');

  const submit = async (payload) => {
    const isSelf = modalAgent?.id === ownSubagent?.id || modalAgent?.isSelf;
    // Signed in, asking an agent is a server call, so wait for the answer before closing the form.
    const ok = await (isSelf ? assignToOwnSubagent(payload.listingIds) : requestAgentManagement(payload));
    if (ok !== false) setModalAgent(null);
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Agent directory</h1>
          <div className="page-sub">Find an agent to manage your properties. They accept or decline, and every property needs a managing agent before guests can book it.</div>
        </div>
      </div>

      <div className="directory-search">
        <span aria-hidden="true">⌕</span>
        <input aria-label="Search agents" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search agents by name or role" />
      </div>

      <div className="directory-grid">
        <article className="card directory-card self-card">
          <div className="directory-top">
            <span className="directory-avatar"><Icon name="user" /></span>
            <div>
              <b>Manage it yourself</b>
              <small>Your own sub-agent</small>
            </div>
          </div>
          <p>Prefer to run a property yourself? Your sub-agent can manage it with full agent tools, and appears to guests like any other agent.</p>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => setModalAgent({ id: ownSubagent?.id || 'self', name: ownSubagent?.name || 'Your sub-agent', isSelf: true })}
          >Manage with my sub-agent</button>
        </article>

        {matches.map((agent) => {
          const { properties, owners } = stats(agent.id);
          const connected = connectedWith(agent.id);
          const pending = hasPending(agent.id);
          return (
            <article className="card directory-card" key={agent.id}>
              <div className="directory-top">
                <button type="button" className="profile-chat-link" aria-label={`View ${agent.name}'s profile`} onClick={() => openProfile('agent', agent.id, agent)}>
                  <ProfileAvatar person={agent} />
                  <span className="profile-chat-copy"><b>{agent.name}</b><small data-text={`${agent.role || 'Agent'}${agent.location ? ` · ${agent.location}` : ''}`} /></span>
                </button>
                {connected && <span className="notice-pill notice-seen">Connected</span>}
                {!connected && pending && <span className="notice-pill notice-in_progress">Request sent</span>}
              </div>
              {agent.bio && <p>{agent.bio}</p>}
              <div className="directory-stats">
                <span><b>{properties}</b> {properties === 1 ? 'property' : 'properties'} managed</span>
                <span><b>{owners}</b> {owners === 1 ? 'owner' : 'owners'}</span>
                {ratingOf(agent.id).count > 0 && <span><b>★ {ratingOf(agent.id).average}</b> ({ratingOf(agent.id).count})</span>}
              </div>
              <div className="directory-actions">
                <button className="btn btn-primary" type="button" aria-label={connected ? `Add more properties for ${agent.name} to manage` : `Request management from ${agent.name}`} onClick={() => setModalAgent(agent)}>
                  {connected ? 'Add more properties' : 'Request management'}
                </button>
                {connected && (
                  <button className="btn btn-ghost" type="button" onClick={() => { setNoticeTarget(agent.id); go('owner-notices'); }}>Message</button>
                )}
              </div>
            </article>
          );
        })}
        {matches.length === 0 && <div className="card notice-none" style={{ gridColumn: '1 / -1' }}>No agents match “{query}”.</div>}
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="drawer-label" style={{ padding: '14px 18px 4px' }}>Your requests</div>
        {myLinks.length === 0 && <div className="readonly-note" style={{ padding: '4px 18px 16px' }}>You have not asked any agent yet.</div>}
        {myLinks.map((link) => (
          <div className="property-readonly" key={link.id} style={{ alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>{agentById(link.agentId)?.name || 'Agent'} <span className={`notice-pill notice-${link.status === 'active' ? 'seen' : link.status === 'pending' ? 'in_progress' : 'open'}`}>{LINK_STATUS[link.status]}</span></div>
              <div className="readonly-note">{link.listingIds.map((id) => ownerListings.find((listing) => listing.id === id)?.name || id).join(', ')} · {fmtDate(String(link.requestedAt).slice(0, 10))}</div>
            </div>
            {link.status === 'pending' && (
              <button className="chip-link" type="button" aria-label={`Cancel request to ${agentById(link.agentId)?.name || 'agent'}`} onClick={() => cancelAgentLink(link.id)}>Cancel</button>
            )}
          </div>
        ))}
      </div>

      {modalAgent && (
        <ManageRequestModal
          agent={modalAgent}
          isSelf={Boolean(modalAgent.isSelf)}
          ownerListings={ownerListings}
          links={agentLinks}
          currentOwner={currentOwner}
          agentById={agentById}
          onClose={() => setModalAgent(null)}
          onSubmit={submit}
        />
      )}
    </div>
  );
}

const HOLD_LABEL = { pending: 'Waiting for you', approved: 'Approved', declined: 'Declined', cancelled: 'Withdrawn' };

function HoldRow({ hold, listingById, agentById, fmtDate, actions }) {
  return (
    <div className="property-readonly hold-row" style={{ alignItems: 'flex-start' }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13.5 }}>
          {listingById(hold.listingId)?.name || 'Property'} · {fmtDate(hold.in)} → {fmtDate(hold.out)}
          <span className={`notice-pill notice-${hold.status === 'approved' ? 'done' : hold.status === 'pending' ? 'in_progress' : 'open'}`}>{HOLD_LABEL[hold.status]}</span>
        </div>
        <div className="readonly-note">Requested by {agentById(hold.agentId)?.name || 'agent'}{hold.note ? ` — “${hold.note}”` : ''}</div>
        {hold.responseNote && <div className="readonly-note">Reply: {hold.responseNote}</div>}
      </div>
      {actions}
    </div>
  );
}

export function OwnerHoldRequestsView({ context }) {
  const { agentById, currentOwner, fmtDate, holdRequests, listingById, respondToHold } = context;
  const [notes, setNotes] = useState({});
  const mine = holdRequests.filter((hold) => hold.ownerId === currentOwner).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const pending = mine.filter((hold) => hold.status === 'pending');
  const history = mine.filter((hold) => hold.status !== 'pending');

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Hold requests</h1>
          <div className="page-sub">When your agent needs dates held (for a client who is not on Clariva yet), they ask here. Approving blocks the dates as an offline reservation.</div>
        </div>
      </div>

      <div className="card">
        <div className="drawer-label" style={{ padding: '14px 18px 4px' }}>Waiting for you ({pending.length})</div>
        {pending.length === 0 && <div className="readonly-note" style={{ padding: '4px 18px 16px' }}>No requests right now.</div>}
        {pending.map((hold) => (
          <HoldRow
            key={hold.id}
            hold={hold}
            listingById={listingById}
            agentById={agentById}
            fmtDate={fmtDate}
            actions={(
              <div className="hold-actions">
                <input
                  aria-label={`Reply note for hold on ${listingById(hold.listingId)?.name || 'property'}`}
                  placeholder="Optional note to the agent"
                  value={notes[hold.id] || ''}
                  onChange={(event) => setNotes((previous) => ({ ...previous, [hold.id]: event.target.value }))}
                />
                <button className="btn btn-primary" type="button" onClick={() => respondToHold(hold.id, true, notes[hold.id] || '')}>Approve hold</button>
                <button className="btn btn-ghost" type="button" onClick={() => respondToHold(hold.id, false, notes[hold.id] || '')}>Decline</button>
              </div>
            )}
          />
        ))}
      </div>

      {history.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="drawer-label" style={{ padding: '14px 18px 4px' }}>History</div>
          {history.map((hold) => <HoldRow key={hold.id} hold={hold} listingById={listingById} agentById={agentById} fmtDate={fmtDate} />)}
        </div>
      )}
    </div>
  );
}

/** Agent side: incoming manage requests, owners + all their listings (auto updates), and hold requests sent. */
export function AgentOwnerHubView({ context }) {
  const {
    agentLinks, agentById, currentAgent, agentOwners, agentVisibleListings, fmtDate, holdRequests, listingById,
    openListing, openProfile, ownerById, respondToAgentLink, cancelHoldRequest, openHoldRequest, setStatusMessage,
  } = context;
  const incoming = agentLinks.filter((link) => link.agentId === currentAgent && link.status === 'pending');
  const myHolds = holdRequests.filter((hold) => hold.agentId === currentAgent).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Owner Hub</h1>
          <div className="page-sub">See the owners of the properties you manage and which homes belong to each.</div>
        </div>
      </div>

      {incoming.length > 0 && (
        <div className="card" style={{ marginBottom: 16, borderLeft: '3px solid var(--teal)' }}>
          <div className="drawer-label" style={{ padding: '14px 18px 4px' }}>Requests to manage ({incoming.length})</div>
          {incoming.map((link) => {
            const owner = ownerById(link.ownerId);
            return (
              <div className="property-readonly" key={link.id} style={{ alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{owner?.name || 'An owner'} wants you to manage</div>
                  <div className="readonly-note">{link.listingIds.map((id) => listingById(id)?.name || link.listingNames?.[id] || id).join(', ')}</div>
                  {link.message && <div style={{ fontSize: 13, marginTop: 4 }}>“{link.message}”</div>}
                </div>
                <div className="hold-actions">
                  <button className="btn btn-primary" type="button" aria-label={`Accept request from ${owner?.name || 'owner'}`} onClick={() => respondToAgentLink(link.id, true)}>Accept</button>
                  <button className="btn btn-ghost" type="button" aria-label={`Decline request from ${owner?.name || 'owner'}`} onClick={() => respondToAgentLink(link.id, false)}>Decline</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        {agentOwners.length === 0 && (
          <div className="readonly-note" style={{ padding: 20, textAlign: 'center' }}>
            No owners are currently linked to your listings. Owners find you in their Agent directory and send a request.
          </div>
        )}
        {agentOwners.map((owner) => {
          const ownerListings = agentVisibleListings.filter((listing) => listing.ownerId === owner.id);
          const managed = ownerListings.filter((listing) => listing.agentId === currentAgent);
          return (
            <section className="owner-hub-block" key={owner.id}>
              <div className="property-readonly">
                <button type="button" className="profile-chat-link" aria-label={`View ${owner.name}'s profile`} onClick={() => openProfile('owner', owner.id, owner)}>
                  <ProfileAvatar person={owner} />
                  <span className="profile-chat-copy">
                    <b>{owner.name}</b>
                    <small data-text={`You manage ${managed.map((listing) => listing.name).join(', ') || 'none yet'}`} />
                  </span>
                </button>
                <span className="notice-pill notice-auto"><Icon name="layers" /> Auto updates on</span>
              </div>
              <div className="owner-hub-listings">
                {ownerListings.map((listing) => {
                  const mine = listing.agentId === currentAgent;
                  return (
                    <div className="owner-hub-listing" key={listing.id}>
                      <button type="button" className="owner-hub-photo" aria-label={`Open ${listing.name}`} onClick={() => openListing(listing.id)}><PropertyPhoto listing={listing} /></button>
                      <div>
                        <b>{listing.name}</b>
                        <small>{listing.type} · {formatRate(listing)}/night</small>
                        <small>{mine ? 'Managed by you' : listing.agentId ? `Managed by ${agentById(listing.agentId)?.name || 'another agent'}` : 'No agent yet'}</small>
                      </div>
                      {mine && (
                        <button className="chip-link" type="button" aria-label={`Request hold for ${listing.name}`} onClick={() => openHoldRequest(listing.id)}>Request hold</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="drawer-label" style={{ padding: '14px 18px 4px' }}>Hold requests you sent</div>
        {myHolds.length === 0 && <div className="readonly-note" style={{ padding: '4px 18px 16px' }}>None yet. Use “Request hold” on a property to ask its owner to hold dates.</div>}
        {myHolds.map((hold) => (
          <HoldRow
            key={hold.id}
            hold={hold}
            listingById={listingById}
            agentById={(id) => ({ name: id === currentAgent ? 'You' : agentById(id)?.name })}
            fmtDate={fmtDate}
            actions={hold.status === 'pending' ? (
              <button className="chip-link" type="button" onClick={() => { cancelHoldRequest(hold.id); setStatusMessage?.('Hold request withdrawn.'); }}>Withdraw</button>
            ) : null}
          />
        ))}
      </div>
    </div>
  );
}
