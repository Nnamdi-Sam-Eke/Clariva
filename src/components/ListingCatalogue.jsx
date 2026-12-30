import { useMemo, useState } from 'react';
import Icon from './Icon';
import {
  CURRENCIES, CURRENCY_CODES, formatRate, listingCurrency, symbolOf,
} from '../lib/money';
import { todayISO } from '../lib/today';

function hasDateRangeOverlap(startA, endA, startB, endB) {
  return new Date(startA) < new Date(endB) && new Date(startB) < new Date(endA);
}

function normalizeDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '' : value;
}

/** Airbnb-style catalogue grid with filters + carousel + bookmark */
export default function ListingCatalogue({
  listings = [],
  reservations = [],
  onOpenListing,
  onBookmark,
  onBookNow,
  isBookmarked,
  bookmarksEnabled = true,
  title = 'Explore stays',
  subtitle = 'Browse places to stay — filter by type, price, and location.',
  emptyText = 'No listings match your filters.',
}) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [maxPrice, setMaxPrice] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [location, setLocation] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [carousel, setCarousel] = useState({});

  const types = useMemo(() => {
    const set = new Set(listings.map((l) => l.type).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [listings]);

  const isDateRangeSelected = Boolean(checkIn && checkOut && normalizeDate(checkIn) && normalizeDate(checkOut));

  const isListingAvailableForRange = (listingId, start, end) => {
    const startDate = normalizeDate(start);
    const endDate = normalizeDate(end);
    if (!startDate || !endDate || new Date(`${endDate}T00:00:00`) <= new Date(`${startDate}T00:00:00`)) {
      return true;
    }

    return !reservations.some((reservation) => {
      if (!reservation || reservation.listing !== listingId) return false;
      if (!reservation.in || !reservation.out) return false;
      if (reservation.status === 'rejected' || reservation.status === 'cancelled') return false;
      return hasDateRangeOverlap(startDate, endDate, reservation.in, reservation.out);
    });
  };

  const filtered = useMemo(() => {
    return listings.filter((l) => {
      if (type !== 'all' && l.type !== type) return false;
      if (currencyFilter && listingCurrency(l) !== currencyFilter) return false;
      if (currencyFilter && maxPrice && Number(l.rate) > Number(maxPrice)) return false;
      const loc = (l.location || l.area || l.city || '').toLowerCase();
      if (location && !loc.includes(location.toLowerCase()) && !(l.name || '').toLowerCase().includes(location.toLowerCase())) return false;
      const hay = `${l.name} ${l.type} ${l.location || ''} ${l.area || ''}`.toLowerCase();
      if (q && !hay.includes(q.toLowerCase())) return false;
      if (isDateRangeSelected && onlyAvailable && !isListingAvailableForRange(l.id, checkIn, checkOut)) return false;
      return true;
    });
  }, [checkIn, checkOut, currencyFilter, isDateRangeSelected, listings, location, maxPrice, onlyAvailable, q, type]);

  const photosOf = (l) => {
    const photos = l.photos?.length
      ? l.photos
      : [{ type: 'placeholder', label: l.name }];
    return photos;
  };

  const shift = (id, dir, len) => {
    setCarousel((prev) => {
      const cur = prev[id] || 0;
      const next = (cur + dir + len) % len;
      return { ...prev, [id]: next };
    });
  };

  const clearDates = () => {
    setCheckIn('');
    setCheckOut('');
    setOnlyAvailable(false);
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          <div className="page-sub">{subtitle}</div>
        </div>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
        <label style={{ flex: '1 1 160px' }}>
          <span className="readonly-note">Search</span>
          <input className="role-select" style={{ width: '100%', marginTop: 4 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or keyword" />
        </label>
        <label style={{ flex: '1 1 120px' }}>
          <span className="readonly-note">Location</span>
          <input className="role-select" style={{ width: '100%', marginTop: 4 }} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Area / city" />
        </label>
        <label style={{ flex: '0 1 140px' }}>
          <span className="readonly-note">Property type</span>
          <select className="role-select" style={{ width: '100%', marginTop: 4 }} value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((t) => <option key={t} value={t}>{t === 'all' ? 'All types' : t}</option>)}
          </select>
        </label>
        <label style={{ flex: '0 1 150px' }}>
          <span className="readonly-note">Currency</span>
          <select className="role-select" style={{ width: '100%', marginTop: 4 }} value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)}>
            <option value="">Any currency</option>
            {CURRENCY_CODES.map((code) => <option key={code} value={code}>{CURRENCIES[code].label}</option>)}
          </select>
        </label>
        <label style={{ flex: '0 1 140px' }}>
          <span className="readonly-note">Max price / night</span>
          <input className="role-select" style={{ width: '100%', marginTop: 4 }} type="number" min="0" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder={currencyFilter ? `Any ${symbolOf(currencyFilter)} price` : 'Any'} />
        </label>
        {maxPrice && !currencyFilter && <div className="readonly-note" role="status" style={{ flexBasis: '100%' }}>Choose a currency to apply the price limit — prices in different currencies are never compared.</div>}
        <label style={{ flex: '0 1 150px' }}>
          <span className="readonly-note">Check-in</span>
          <input className="role-select" style={{ width: '100%', marginTop: 4 }} type="date" value={checkIn} min={todayISO()} onChange={(e) => setCheckIn(e.target.value)} />
        </label>
        <label style={{ flex: '0 1 150px' }}>
          <span className="readonly-note">Check-out</span>
          <input className="role-select" style={{ width: '100%', marginTop: 4 }} type="date" value={checkOut} min={checkIn || todayISO()} onChange={(e) => setCheckOut(e.target.value)} />
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 48 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} />
            Available only
          </label>
          {(checkIn || checkOut) && <button type="button" className="btn btn-ghost" onClick={clearDates}>Clear dates</button>}
        </div>
      </div>

      {isDateRangeSelected && (
        <div className="card" style={{ padding: 12, marginBottom: 16, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div className="readonly-note">
            {new Date(`${checkIn}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} → {' '}
            {new Date(`${checkOut}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          </div>
          <div className="readonly-note">{filtered.length} stays shown</div>
        </div>
      )}

      <div className="explore-grid">
        {filtered.map((l) => {
          const photos = photosOf(l);
          const cardKey = l.offerId ? `${l.id}~${l.offerId}` : l.id;
          const idx = carousel[cardKey] || 0;
          const photo = photos[idx % photos.length];
          const saved = bookmarksEnabled && isBookmarked?.(l.id);
          const isRangeBlocked = isDateRangeSelected && !isListingAvailableForRange(l.id, checkIn, checkOut);
          return (
            <div key={cardKey} className="card listing-card explore-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', opacity: isRangeBlocked ? 0.82 : 1 }}>
              <div className="listing-photo" style={{ position: 'relative', minHeight: 160, background: 'var(--paper)' }}>
                {photo?.type === 'image' && photo.src ? (
                  <img
                    src={photo.src}
                    alt={`${l.name} photo ${idx + 1} of ${photos.length}`}
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', height: 160, objectFit: 'cover' }}
                  />
                ) : (
                  <div style={{ height: 160, display: 'grid', placeItems: 'center' }}><Icon name="home2" /></div>
                )}
                {photos.length > 1 && (
                  <>
                    <button type="button" className="btn btn-ghost" style={{ position: 'absolute', left: 6, top: '50%', transform: 'translateY(-50%)', padding: '4px 8px' }} onClick={() => shift(cardKey, -1, photos.length)} aria-label="Previous photo">‹</button>
                    <button type="button" className="btn btn-ghost" style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', padding: '4px 8px' }} onClick={() => shift(cardKey, 1, photos.length)} aria-label="Next photo">›</button>
                    <span className="readonly-note" style={{ position: 'absolute', bottom: 6, right: 8, background: 'rgba(0,0,0,0.75)', color: '#fff', padding: '2px 6px', borderRadius: 6, fontSize: 11 }}>{idx + 1}/{photos.length}</span>
                  </>
                )}
                {bookmarksEnabled && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    aria-label={saved ? 'Saved, remove bookmark' : 'Save listing to bookmarks'}
                    aria-pressed={!!saved}
                    onClick={() => onBookmark?.(l.id)}
                    style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px', background: 'rgba(255,255,255,0.9)' }}
                  >
                    {saved ? '★ Saved' : '☆ Save'}
                  </button>
                )}
              </div>
              <div className="listing-body" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <button className="chip-link listing-name" type="button" onClick={() => onOpenListing?.(l.id, l.offerId)} style={{ fontWeight: 600, fontSize: 15, textAlign: 'left' }}>{l.name}</button>
                  {isDateRangeSelected && (
                    <span className={`pill ${isRangeBlocked ? 'pill-warning' : 'pill-confirmed'}`} style={{ fontSize: 11 }}>
                      {isRangeBlocked ? 'Booked' : 'Available'}
                    </span>
                  )}
                </div>
                <div className="listing-meta">
                  {l.type || 'Property'} · {l.location || l.area || l.city || 'Location not listed'}
                </div>
                {l.listedBy && <div className="listing-meta">Listed by {l.listedBy}</div>}
                <div className="listing-meta">
                  {l.occ ? `${l.occ} occupancy` : 'Flexible occupancy'} ·{' '}
                  {l.amenities?.length ? l.amenities.slice(0, 3).join(' · ') : 'Features not listed yet'}
                </div>
                <div className="listing-stats" style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="price-tag"><strong>{formatRate(l)}</strong> / night</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {onBookNow && (
                      <button className="btn btn-primary" type="button" onClick={() => onBookNow(l.id, l.offerId)} style={{ padding: '5px 10px', fontSize: 12 }}>
                        Book now
                      </button>
                    )}
                    <button className="btn btn-ghost" type="button" onClick={() => onOpenListing?.(l.id, l.offerId)} style={{ padding: '5px 10px', fontSize: 12 }}>View</button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {filtered.length === 0 && (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-faint)', marginTop: 12 }}>{emptyText}</div>
      )}
    </div>
  );
}
