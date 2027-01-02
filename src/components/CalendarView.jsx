import { useMemo, useState } from 'react';
import DayControls from './DayControls';
import IcalImportPanel from './IcalImportPanel';
import { resolveDay } from '../lib/dayRules';
import {
  NEW_LISTING_CURRENCY, formatMoney, formatTotals, listingCurrency, reservationCurrency, sumByCurrency,
} from '../lib/money';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 86400000;

function toISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fromISO(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function dayDiff(first, second) {
  return Math.round((second.getTime() - first.getTime()) / DAY_MS);
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function matchesStatus(reservation, status) {
  if (status === 'rejected') return reservation.status === 'rejected';
  if (reservation.status === 'rejected') return false;
  if (status === 'pending') return reservation.status === 'pending';
  if (status === 'confirmed') return reservation.status === 'confirmed' && !reservation.offlineBooking && !reservation.maintenanceBlock && !reservation.dayBlock;
  if (status === 'blocked') return Boolean(reservation.dayBlock);
  if (status === 'offline') return Boolean(reservation.offlineBooking);
  if (status === 'maintenance') return Boolean(reservation.maintenanceBlock);
  if (status === 'cancelled') return reservation.status === 'cancelled';
  return true;
}

/** Splits a reservation into one segment per calendar week and stacks overlapping segments into lanes. */
function layoutWeek(weekStart, items) {
  const segments = [];
  items.forEach((item) => {
    const start = Math.max(0, dayDiff(weekStart, fromISO(item.reservation.in)));
    const end = Math.min(7, dayDiff(weekStart, fromISO(item.reservation.out)));
    if (end <= 0 || start >= 7 || end <= start) return;
    segments.push({
      ...item,
      startCol: start + 1,
      endCol: end + 1,
      continuesBefore: dayDiff(weekStart, fromISO(item.reservation.in)) < 0,
      continuesAfter: dayDiff(weekStart, fromISO(item.reservation.out)) > 7,
    });
  });
  segments.sort((a, b) => a.startCol - b.startCol || b.endCol - a.endCol);
  const laneEnds = [];
  segments.forEach((segment) => {
    let lane = laneEnds.findIndex((end) => end <= segment.startCol);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = segment.endCol;
    segment.lane = lane;
  });
  return { segments, lanes: Math.max(1, laneEnds.length) };
}

/**
 * Airbnb-style month calendar shared by every role. What each bar says and who may open it is
 * decided by the caller (describeBar / onOpenBar) so privacy rules stay in one place.
 */
export default function CalendarView({
  mode,
  listings,
  reservations = [],
  maintenanceBlocks = [],
  describeBar,
  onOpenBar,
  startDate,
  onChangeStartDate,
  onOpenMaintenance,
  ownerById = () => null,
  agentById = () => null,
  onExportICal,
  exportLabel = 'Add to my calendar (.ics)',
  readOnlyListingIds = [],
  dayRules = [],
  canEditDays = () => false,
  onDayRuleAction,
  onRemoveDayRule,
  onImportIcal,
}) {
  const [propertyId, setPropertyId] = useState('all');
  const [ownerId, setOwnerId] = useState('all');
  const [agentId, setAgentId] = useState('all');
  const [status, setStatus] = useState('all');
  const [range, setRange] = useState({ start: '', end: '' });

  const owners = useMemo(() => {
    const ids = [...new Set(listings.map((listing) => listing.ownerId).filter(Boolean))];
    return ids.map((id) => ({ id, name: ownerById(id)?.name || 'Owner' }));
  }, [listings, ownerById]);
  const agents = useMemo(() => {
    const ids = [...new Set(listings.map((listing) => listing.agentId).filter(Boolean))];
    return ids.map((id) => ({ id, name: agentById(id)?.name || 'Agent' }));
  }, [listings, agentById]);

  const subset = listings.filter((listing) => (
    (propertyId === 'all' || listing.id === propertyId)
    && (ownerId === 'all' || listing.ownerId === ownerId)
    && (agentId === 'all' || listing.agentId === agentId)
  ));
  const single = subset.length === 1 ? subset[0] : null;

  const month = startOfMonth(startDate);
  const monthLabel = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const gridStart = new Date(month);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());
  const lastOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weekCount = Math.ceil((dayDiff(gridStart, lastOfMonth) + 1) / 7);
  const todayISO = toISO(new Date());

  const subsetIds = new Set(subset.map((listing) => listing.id));
  const items = reservations
    .filter((reservation) => subsetIds.has(reservation.listing) && matchesStatus(reservation, status))
    .map((reservation) => ({
      reservation,
      listing: subset.find((listing) => listing.id === reservation.listing),
    }));

  const weeks = Array.from({ length: weekCount }, (_, weekIndex) => {
    const weekStart = new Date(gridStart);
    weekStart.setDate(gridStart.getDate() + weekIndex * 7);
    const days = Array.from({ length: 7 }, (__, dayIndex) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + dayIndex);
      return date;
    });
    return { weekStart, days, ...layoutWeek(weekStart, items) };
  });

  const goMonth = (offset) => onChangeStartDate(() => new Date(month.getFullYear(), month.getMonth() + offset, 1));
  const goToday = () => onChangeStartDate(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
  });

  const editable = Boolean(single && onDayRuleAction && canEditDays(single));
  const pickDay = (iso) => {
    if (!editable || iso < todayISO) return;
    setRange((current) => {
      if (!current.start || current.end) return { start: iso, end: '' };
      return iso < current.start ? { start: iso, end: current.start } : { start: current.start, end: iso };
    });
  };
  const inRange = (iso) => Boolean(range.start && iso >= range.start && iso <= (range.end || range.start));

  const blockedByMaintenance = (listingId, iso) => reservations.some((item) => (
    item.listing === listingId && (item.maintenanceBlock || item.dayBlock) && item.status !== 'cancelled' && iso >= item.in && iso < item.out
  ));

  const monthSummary = useMemo(() => {
    if (mode === 'client' || subset.length === 0) return null;
    const monthStartISO = toISO(month);
    const nextMonthStart = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const monthEndISO = toISO(nextMonthStart);
    const daysInMonth = Math.max(1, dayDiff(month, nextMonthStart));
    let bookedNights = 0;
    const confirmedOverlapping = [];
    const pendingOverlapping = [];
    const emptyCurrency = subset[0] ? listingCurrency(subset[0]) : NEW_LISTING_CURRENCY;
    const currencyOf = (r) => reservationCurrency(r, subset.find((l) => l.id === r.listing));

    items.forEach(({ reservation: r }) => {
      if (r.maintenanceBlock || r.dayBlock || r.status === 'cancelled' || r.status === 'rejected') return;
      const overlapStart = r.in > monthStartISO ? r.in : monthStartISO;
      const overlapEnd = r.out < monthEndISO ? r.out : monthEndISO;
      if (overlapEnd <= overlapStart) return;
      const nights = dayDiff(fromISO(overlapStart), fromISO(overlapEnd));
      if (r.status === 'confirmed') {
        bookedNights += nights;
        confirmedOverlapping.push(r);
      } else if (r.status === 'pending') {
        pendingOverlapping.push(r);
      }
    });

    const totalPossibleNights = subset.length * daysInMonth;
    const occupancyPct = Math.min(100, Math.round((bookedNights / totalPossibleNights) * 100));
    const confirmedRevenue = sumByCurrency(confirmedOverlapping, (r) => r.paid || 0, currencyOf);
    const pendingRevenue = sumByCurrency(pendingOverlapping, (r) => r.paid || 0, currencyOf);

    return {
      bookedNights,
      totalPossibleNights,
      occupancyPct,
      confirmedRevenue,
      pendingCount: pendingOverlapping.length,
      pendingRevenue,
      emptyCurrency,
    };
  }, [items, mode, month, subset]);

  return (
    <div className="view active acal-view">
      <div className="page-head">
        <div>
          <h1 className="page-title">Calendar</h1>
          <div className="page-sub">{mode === 'client' ? 'Availability across stays — reserved nights are unavailable to book.' : 'Every reservation and held booking request is shown for each property.'}</div>
        </div>
        {onExportICal && subset.length > 0 && (
          <button className="btn btn-ghost" type="button" onClick={() => onExportICal(subset)}>{exportLabel}</button>
        )}
      </div>

      <div className="cal-toolbar">
        <div className="nav-arrows" aria-label="Calendar month">
          <button type="button" aria-label="Previous month" onClick={() => goMonth(-1)}>‹</button>
          <button type="button" aria-label="Next month" onClick={() => goMonth(1)}>›</button>
        </div>
        <div className="cal-toolbar-range">
          <h2 className="range acal-month" aria-live="polite">{monthLabel}</h2>
          <span className="cal-toolbar-caption">{mode === 'client' ? 'Availability calendar' : `${subset.length} ${subset.length === 1 ? 'property' : 'properties'}`}</span>
        </div>
        <button type="button" className="cal-today" onClick={goToday}>Today</button>
      </div>

      <div className="cal-filters" aria-label="Calendar filters">
        <label>Property
          <select aria-label="Filter calendar by property" value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
            <option value="all">All properties</option>
            {listings.map((listing) => <option value={listing.id} key={listing.id}>{listing.name}</option>)}
          </select>
        </label>
        {mode !== 'client' && <>
          <label>Owner
            <select aria-label="Filter calendar by owner" value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
              <option value="all">All owners</option>
              {owners.map((owner) => <option value={owner.id} key={owner.id}>{owner.name}</option>)}
            </select>
          </label>
          <label>Agent
            <select aria-label="Filter calendar by agent" value={agentId} onChange={(event) => setAgentId(event.target.value)}>
              <option value="all">All agents</option>
              {agents.map((agent) => <option value={agent.id} key={agent.id}>{agent.name}</option>)}
            </select>
          </label>
        </>}
        <label>Reservation status
          <select aria-label="Filter calendar by reservation status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="offline">Offline reservations</option>
            <option value="maintenance">Maintenance blocks</option>
            <option value="blocked">Blocked dates</option>
            <option value="cancelled">Cancelled</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
      </div>

      {monthSummary && (
        <div className="cal-summary-bar" aria-label={`Monthly summary for ${monthLabel}`}>
          <div className="cal-summary-stat">
            <small>Booked nights</small>
            <strong className="mono">{monthSummary.bookedNights} / {monthSummary.totalPossibleNights}</strong>
          </div>
          <div className="cal-summary-stat">
            <small>Occupancy</small>
            <strong className="mono">{monthSummary.occupancyPct}%</strong>
          </div>
          <div className="cal-summary-stat">
            <small>Confirmed revenue</small>
            <strong className="mono" style={{ color: 'var(--success)' }}>{formatTotals(monthSummary.confirmedRevenue, monthSummary.emptyCurrency)}</strong>
          </div>
          <div className="cal-summary-stat">
            <small>Pending requests</small>
            <strong className="mono" style={{ color: monthSummary.pendingCount ? 'var(--warning)' : 'var(--ink)' }}>
              {monthSummary.pendingCount}
              {monthSummary.pendingCount > 0 ? ` · ${formatTotals(monthSummary.pendingRevenue, monthSummary.emptyCurrency)}` : ''}
            </strong>
          </div>
        </div>
      )}

      {subset.length === 0 ? (
        <div className="cal-wrap"><div className="cal-empty">No listings match these filters.</div></div>
      ) : (
        <div className="acal" role="group" aria-label={`Calendar for ${single ? single.name : 'all selected properties'}, ${monthLabel}`}>
          <div className="acal-head" aria-hidden="true">
            {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
          </div>
          {weeks.map(({ weekStart, days, segments, lanes }) => (
            <div
              className="acal-week"
              key={toISO(weekStart)}
              style={{ gridTemplateRows: `34px repeat(${lanes}, 30px) 10px` }}
            >
              {days.map((date, index) => {
                const iso = toISO(date);
                const outside = date.getMonth() !== month.getMonth();
                const past = iso < todayISO;
                const blocked = single && blockedByMaintenance(single.id, iso);
                const resolved = single && !outside ? resolveDay(single, iso, dayRules) : null;
                const picked = editable && inRange(iso);
                return (
                  <div
                    key={iso}
                    className={`acal-day${outside ? ' outside' : ''}${past ? ' past' : ''}${iso === todayISO ? ' today' : ''}${blocked ? ' blocked' : ''}${editable && !past ? ' pickable' : ''}${picked ? ' picked' : ''}`}
                    style={{ gridColumn: index + 1, gridRow: '1 / -1' }}
                    title={date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                    onClick={() => pickDay(iso)}
                  >
                    <span className="acal-num">{date.getDate() === 1 ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : date.getDate()}</span>
                    {resolved && !blocked && resolved.rate ? (
                      <span className={`acal-price${resolved.customRate ? ' custom' : ''}`} aria-hidden="true">
                        {formatMoney(resolved.rate, listingCurrency(single))}{resolved.minNights > 1 ? <small className="acal-min"> · {resolved.minNights}n min</small> : null}
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {segments.map((segment) => {
                const { reservation, listing } = segment;
                const bar = describeBar(reservation, listing, mode);
                const first = !segment.continuesBefore;
                const classes = `acal-bar ${bar.className || ''}${segment.continuesBefore ? ' cont-before' : ''}${segment.continuesAfter ? ' cont-after' : ''}`;
                const style = {
                  gridColumn: `${segment.startCol} / ${segment.endCol}`,
                  gridRow: segment.lane + 2,
                  background: bar.background,
                  cursor: bar.clickable ? 'pointer' : 'default',
                };
                const content = (
                  <>
                    <span className="acal-bar-label">{bar.label}</span>
                    {bar.sub ? <span className="acal-bar-sub">· {bar.sub}</span> : null}
                    {!single && subset.length > 1 && first ? <span className="acal-bar-sub">· {listing.name}</span> : null}
                  </>
                );
                const open = bar.clickable ? () => onOpenBar(reservation) : undefined;
                if (!first) {
                  return (
                    <button
                      key={`${reservation.id}-${toISO(weekStart)}`}
                      type="button"
                      className={classes}
                      style={style}
                      tabIndex={-1}
                      aria-hidden="true"
                      onClick={open}
                    >{content}</button>
                  );
                }
                return (
                  <button
                    key={`${reservation.id}-${toISO(weekStart)}`}
                    type="button"
                    className={classes}
                    style={style}
                    onClick={open}
                    aria-label={bar.aria}
                    title={bar.title}
                  >{content}</button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {editable && (
        <DayControls
          listing={single}
          rules={dayRules}
          range={range}
          onRangeChange={setRange}
          onApply={onDayRuleAction}
          onRemoveRule={onRemoveDayRule}
          today={todayISO}
        />
      )}
      {editable && onImportIcal && (
        <IcalImportPanel
          listing={single}
          rules={dayRules}
          reservations={reservations}
          maintenanceBlocks={maintenanceBlocks}
          today={todayISO}
          onApplyImport={onImportIcal}
        />
      )}
      {single && onDayRuleAction && !editable && mode !== 'client' && (
        <div className="readonly-note" style={{ marginTop: 8 }}>Only the owner or managing agent can change prices, blocks and minimum stays for this property.</div>
      )}

      {mode !== 'client' && <div className="cal-legend">
        <span><span className="legend-dot" style={{ background: 'var(--teal)' }} />Confirmed stay</span>
        <span><span className="legend-dot dashed" />Pending request</span>
        <span><span className="legend-dot" style={{ background: 'var(--warning)' }} />Offline reservation</span>
        <span><span className="legend-dot" style={{ background: 'var(--danger)' }} />Maintenance block</span>
        <span><span className="legend-dot" style={{ background: 'var(--ink-faint)' }} />Blocked by host</span>
        {onOpenMaintenance && <button type="button" className="chip-link" onClick={onOpenMaintenance}>+ Block maintenance dates</button>}
      </div>}
      {mode === 'client' && (
        <div className="cal-legend">
          <span><span className="legend-dot" style={{ background: 'var(--teal)' }} />Your stay or pending request</span>
          <span><span className="legend-dot" style={{ background: 'var(--ink-faint)' }} />Reserved by another guest</span>
          {single && <span>Nightly rate shown on open days</span>}
        </div>
      )}
      {readOnlyListingIds.length > 0 && mode === 'agent' && (
        <div className="readonly-note" style={{ marginTop: 8 }}>Properties of owners you are connected to are shown read-only: bookings appear as “Booked” without guest details.</div>
      )}
    </div>
  );
}
