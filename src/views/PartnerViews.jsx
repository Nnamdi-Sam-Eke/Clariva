import { useState } from 'react';
import { sellRate } from '../lib/partner';

import {
  formatMoney, formatTotals, listingCurrency, reservationCurrency, sumByCurrency,
} from '../lib/money';

const money = formatMoney;
const range = (r, fmtDate) => `${fmtDate(r.in)} to ${fmtDate(r.out)}`;
const STATUS_LABEL = {
  pending: 'Waiting for the owner', active: 'Approved', paused: 'Paused', declined: 'Declined', revoked: 'Ended by the owner', ended: 'Ended',
};

function Notice({ state }) {
  if (!state.text) return null;
  return <div className={state.type === 'error' ? 'booking-error' : 'readonly-note day-controls-ok'} role={state.type === 'error' ? 'alert' : 'status'}>{state.text}</div>;
}

function MarkupForm({
  offer, baseRate, currency, onSave,
}) {
  const [value, setValue] = useState(Number.isInteger(offer.markupPercent) ? String(offer.markupPercent) : '');
  const [msg, setMsg] = useState({ type: '', text: '' });
  const preview = value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= offer.maxMarkup;
  const submit = async (event) => {
    event.preventDefault();
    // Signed in, the server answers, so wait for it.
    const error = await onSave(offer.id, value);
    setMsg(error ? { type: 'error', text: error } : { type: 'ok', text: 'Saved.' });
  };
  return (
    <form className="partner-markup" onSubmit={submit} noValidate>
      <label className="day-controls-field">Your markup (%), up to {offer.maxMarkup}
        <input className="drawer-input" type="number" min="0" max={offer.maxMarkup} value={value} onChange={(event) => setValue(event.target.value)} aria-label={`Markup for offer ${offer.id}`} />
      </label>
      <button className="btn btn-primary" type="submit">Save markup</button>
      {preview && <span className="readonly-note">Guests pay {money(sellRate(baseRate, Number(value)), currency)} on a {money(baseRate, currency)} night.</span>}
      <Notice state={msg} />
    </form>
  );
}

/** Agent view: find owner properties open to partners, manage partnerships, see bookings and markup earned. */
export function PartnerListingsView({ context }) {
  const {
    currentAgent, listings, partnerOffers, RESERVATIONS: reservations, requestPartnership, savePartnerMarkup, changePartnership,
    ownerById: ownerByIdFull, guestById: guestByIdFull, fmtDate,
  } = context;
  const [msg, setMsg] = useState({ type: '', text: '' });
  const mine = partnerOffers.filter((offer) => offer.agentId === currentAgent);
  const openOffer = (listingId) => mine.some((offer) => offer.listingId === listingId && ['pending', 'active', 'paused'].includes(offer.status));
  const available = listings.filter((item) => item.partnerOpen && item.ownerId && item.agentId !== currentAgent && item.published !== false && !openOffer(item.id));
  const listingOf = (id) => listings.find((item) => item.id === id);
  const bookings = reservations.filter((item) => item.partner && item.partner.agentId === currentAgent);
  const emptyCurrency = mine[0] ? listingCurrency(listingOf(mine[0].listingId)) : listingCurrency(available[0]);
  const currencyOfBooking = (item) => reservationCurrency(item, listingOf(item.listing));
  const earned = sumByCurrency(bookings.filter((item) => item.status === 'confirmed'), (item) => item.partner.markupTotal, currencyOfBooking);
  const pendingMarkup = sumByCurrency(bookings.filter((item) => item.status === 'pending'), (item) => item.partner.markupTotal, currencyOfBooking);

  const act = (fn) => async (...args) => {
    const error = await fn(...args);
    setMsg(error ? { type: 'error', text: error } : { type: '', text: '' });
    return error;
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Partner listings</h1>
          <div className="page-sub">Offer owners’ properties to guests under your name and keep the markup the owner allows.</div>
        </div>
      </div>
      <Notice state={msg} />

      <div className="card partner-card">
        <h2 className="field-team-title">Open to partner agents</h2>
        {available.length === 0 ? <p className="readonly-note">No owner has opened a property to partners yet.</p> : (
          <ul className="field-team-list">
            {available.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <div className="readonly-note">{ownerByIdFull(item.ownerId)?.name || 'Owner'} · owner’s rate {money(item.rate, listingCurrency(item))}/night · markup up to {item.partnerMaxMarkup ?? 20}%</div>
                </div>
                <button type="button" className="btn btn-ghost" onClick={() => act(requestPartnership)(item.id)} aria-label={`Request to offer ${item.name}`}>Request to offer</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card partner-card">
        <h2 className="field-team-title">My partnerships</h2>
        {mine.length === 0 ? <p className="readonly-note">You haven’t asked to offer any property yet.</p> : (
          <ul className="field-team-list">
            {mine.map((offer) => {
              const item = listingOf(offer.listingId);
              const live = offer.status === 'active' && Number.isInteger(offer.markupPercent);
              return (
                <li key={offer.id} className="partner-offer">
                  <div>
                    <strong>{item?.name || 'Property'}</strong>
                    <div className="readonly-note">{STATUS_LABEL[offer.status]}{live ? ` · live at +${offer.markupPercent}%` : ''}{offer.status === 'active' && !live ? ' · set your markup to go live' : ''}</div>
                  </div>
                  {['active', 'paused'].includes(offer.status) && item && <MarkupForm offer={offer} baseRate={Number(item.rate) || 0} currency={listingCurrency(item)} onSave={savePartnerMarkup} />}
                  <div className="day-controls-buttons">
                    {offer.status === 'active' && <button type="button" className="chip-link" onClick={() => act(changePartnership)(offer.id, 'pause')} aria-label={`Pause offer for ${item?.name}`}>Pause</button>}
                    {offer.status === 'paused' && <button type="button" className="chip-link" onClick={() => act(changePartnership)(offer.id, 'resume')} aria-label={`Resume offer for ${item?.name}`}>Resume</button>}
                    {['pending', 'active', 'paused'].includes(offer.status) && <button type="button" className="chip-link" onClick={() => act(changePartnership)(offer.id, 'end')} aria-label={`End offer for ${item?.name}`}>End</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card partner-card">
        <h2 className="field-team-title">Bookings through my offers</h2>
        <p className="readonly-note">Confirmed markup: <strong>{formatTotals(earned, emptyCurrency)}</strong> · waiting for confirmation: {formatTotals(pendingMarkup, emptyCurrency)}. Payment between you and the owner is settled outside Clariva for now.</p>
        {bookings.length === 0 ? <p className="readonly-note">No bookings yet.</p> : (
          <ul className="field-team-list">
            {bookings.map((item) => {
              const cur = currencyOfBooking(item);
              return (
              <li key={item.id}>
                <div>
                  <strong>{listingOf(item.listing)?.name || item.listing}</strong>
                  <div className="readonly-note">{guestByIdFull(item.guest)?.name || 'Guest'} · {range(item, fmtDate)} · {item.status}</div>
                </div>
                <div className="partner-split">
                  <div className="partner-split-row"><span>Guest pays</span><strong>{money(item.partner.guestTotal, cur)}</strong></div>
                  <div className="partner-split-row"><span>Owner receives</span><strong>{money(item.partner.ownerTotal, cur)}</strong></div>
                  <div className="partner-split-row"><span>Your markup</span><strong>{money(item.partner.markupTotal, cur)}</strong></div>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function RequestCard({ offer, listing, agentName, onAnswer }) {
  const [cap, setCap] = useState(String(offer.maxMarkup));
  const [msg, setMsg] = useState({ type: '', text: '' });
  const answer = async (approve) => {
    const error = await onAnswer(offer.id, approve, cap);
    if (error) setMsg({ type: 'error', text: error });
  };
  return (
    <li className="partner-offer">
      <div>
        <strong>{agentName}</strong> wants to offer <strong>{listing?.name}</strong>
        <div className="readonly-note">Your rate {money(listing?.rate || 0, listingCurrency(listing))}/night. They would add a markup on top of your rates; everything else stays yours.</div>
      </div>
      <label className="day-controls-field">Highest markup allowed (%)
        <input className="drawer-input" type="number" min="0" max="100" value={cap} onChange={(event) => setCap(event.target.value)} aria-label={`Highest markup for ${agentName}`} />
      </label>
      <div className="day-controls-buttons">
        <button type="button" className="btn btn-primary" onClick={() => answer(true)} aria-label={`Approve ${agentName} for ${listing?.name}`}>Approve</button>
        <button type="button" className="btn btn-ghost" onClick={() => answer(false)} aria-label={`Decline ${agentName} for ${listing?.name}`}>Decline</button>
      </div>
      <Notice state={msg} />
    </li>
  );
}

/** Owner view: answer partner requests, see active partners and every booking made through them. */
export function OwnerPartnersView({ context }) {
  const {
    currentOwner, listings, partnerOffers, RESERVATIONS: reservations, answerPartnership, changePartnership, agentById: agentByIdFull, guestById: guestByIdFull, fmtDate,
  } = context;
  const [msg, setMsg] = useState({ type: '', text: '' });
  const mine = partnerOffers.filter((offer) => offer.ownerId === currentOwner);
  const listingOf = (id) => listings.find((item) => item.id === id);
  const pending = mine.filter((offer) => offer.status === 'pending');
  const partners = mine.filter((offer) => ['active', 'paused'].includes(offer.status));
  const past = mine.filter((offer) => ['declined', 'revoked', 'ended'].includes(offer.status));
  const bookings = reservations.filter((item) => item.partner && listingOf(item.listing)?.ownerId === currentOwner);
  const open = listings.filter((item) => item.ownerId === currentOwner && item.partnerOpen);

  const revoke = async (offerId) => {
    const error = await changePartnership(offerId, 'revoke');
    setMsg(error ? { type: 'error', text: error } : { type: '', text: '' });
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Partner agents</h1>
          <div className="page-sub">Let other agents offer your properties. You approve each agent and cap their markup; your rates, seasons and blocked dates always apply.</div>
        </div>
      </div>
      <Notice state={msg} />

      <div className="card partner-card">
        <h2 className="field-team-title">Open to partners</h2>
        {open.length === 0 ? <p className="readonly-note">None yet. Edit a listing and tick “Open to partner agents” to let agents ask to offer it.</p> : (
          <p className="readonly-note">{open.map((item) => `${item.name} (up to ${item.partnerMaxMarkup ?? 20}%)`).join(' · ')}</p>
        )}
      </div>

      <div className="card partner-card">
        <h2 className="field-team-title">Requests</h2>
        {pending.length === 0 ? <p className="readonly-note">No requests waiting.</p> : (
          <ul className="field-team-list">
            {pending.map((offer) => <RequestCard key={offer.id} offer={offer} listing={listingOf(offer.listingId)} agentName={agentByIdFull(offer.agentId)?.name || 'An agent'} onAnswer={answerPartnership} />)}
          </ul>
        )}
      </div>

      <div className="card partner-card">
        <h2 className="field-team-title">Your partners</h2>
        {partners.length === 0 ? <p className="readonly-note">No active partners.</p> : (
          <ul className="field-team-list">
            {partners.map((offer) => {
              const item = listingOf(offer.listingId);
              const live = offer.status === 'active' && Number.isInteger(offer.markupPercent);
              return (
                <li key={offer.id}>
                  <div>
                    <strong>{agentByIdFull(offer.agentId)?.name || 'An agent'}</strong> · {item?.name}
                    <div className="readonly-note">
                      {offer.status === 'paused' ? 'Paused by the agent' : live ? `Live at +${offer.markupPercent}% — guests pay ${money(sellRate(Number(item?.rate) || 0, offer.markupPercent), listingCurrency(item))} on a ${money(item?.rate || 0, listingCurrency(item))} night` : 'Approved — waiting for them to set a markup'} · cap {offer.maxMarkup}%
                    </div>
                  </div>
                  <button type="button" className="chip-link" onClick={() => revoke(offer.id)} aria-label={`End partnership with ${agentByIdFull(offer.agentId)?.name} for ${item?.name}`}>End partnership</button>
                </li>
              );
            })}
          </ul>
        )}
        {past.length > 0 && <p className="readonly-note">Past: {past.map((offer) => `${agentByIdFull(offer.agentId)?.name || 'Agent'} · ${listingOf(offer.listingId)?.name} (${STATUS_LABEL[offer.status].toLowerCase()})`).join(', ')}</p>}
      </div>

      <div className="card partner-card">
        <h2 className="field-team-title">Bookings through partners</h2>
        {bookings.length === 0 ? <p className="readonly-note">No bookings yet.</p> : (
          <ul className="field-team-list">
            {bookings.map((item) => {
              const cur = reservationCurrency(item, listingOf(item.listing));
              return (
              <li key={item.id}>
                <div>
                  <strong>{listingOf(item.listing)?.name}</strong> · {agentByIdFull(item.partner.agentId)?.name || 'Partner'}
                  <div className="readonly-note">{guestByIdFull(item.guest)?.name || 'Guest'} · {range(item, fmtDate)} · {item.status}</div>
                </div>
                <div className="partner-split">
                  <div className="partner-split-row"><span>You receive</span><strong>{money(item.partner.ownerTotal, cur)}</strong></div>
                  <div className="partner-split-row"><span>Partner markup</span><strong>{money(item.partner.markupTotal, cur)}</strong></div>
                  <div className="partner-split-row"><span>Guest pays</span><strong>{money(item.partner.guestTotal, cur)}</strong></div>
                </div>
              </li>
              );
            })}
          </ul>
        )}
        <p className="readonly-note">Payment between you and each partner is settled outside Clariva for now.</p>
      </div>
    </div>
  );
}
