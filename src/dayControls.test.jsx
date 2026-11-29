import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { LISTINGS, RESERVATIONS } from './data';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const day = (monthsAhead, dayOfMonth) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + monthsAhead, dayOfMonth);
};
const plus = (date, count) => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };

async function openBookingMonth(user, target) {
  for (let step = 0; step < 24; step += 1) {
    if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === target) return;
    await user.click(screen.getByRole('button', { name: 'Next month' }));
  }
  throw new Error(`Date picker never reached ${target}`);
}
const dayButton = (date) => screen.getByRole('button', {
  name: new RegExp(`^${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`),
});

async function openBookingForm(user) {
  await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
  await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
  await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 10000 }));
  const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
  await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
  return screen.findByRole('dialog', { name: 'Request to book Villa Lagos' });
}

const rule = (extra) => ({ id: `DAY-${Math.random()}`, listing: 'L1', createdAt: '2026-11-01T00:00:00.000Z', ...extra });

describe('Day-level calendar controls', () => {
  it('lets an owner price, block and set a minimum stay, and tells the managing agent', async () => {
    const start = day(2, 10);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    await screen.findByRole('heading', { level: 2, name: monthName(new Date()) });
    // Controls only appear once a single property is chosen.
    expect(screen.queryByRole('region', { name: /Day controls/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Filter calendar by property'), 'Villa Lagos');
    const panel = await screen.findByRole('region', { name: 'Day controls for Villa Lagos' });

    const setRange = (from, to) => {
      fireEvent.change(within(panel).getByLabelText('Rule start date'), { target: { value: iso(from) } });
      fireEvent.change(within(panel).getByLabelText('Rule end date'), { target: { value: iso(to) } });
    };

    // Price a festive week as a repeating named season.
    setRange(start, plus(start, 6));
    expect(within(panel).getByText('7 nights selected')).toBeTruthy();
    await user.click(within(panel).getByRole('radio', { name: 'Set a nightly price' }));
    await user.type(within(panel).getByLabelText('Nightly price ($)'), '300');
    await user.click(within(panel).getByRole('checkbox', { name: 'Save as a named season' }));
    await user.click(within(panel).getByRole('button', { name: 'Apply price' }));
    expect(await within(panel).findByRole('alert')).toHaveProperty('textContent', 'Give the season a name, or untick “Save as a named season”.');
    await user.type(within(panel).getByLabelText('Season name'), 'Festive week');
    await user.click(within(panel).getByRole('checkbox', { name: 'Repeat every year' }));
    await user.click(within(panel).getByRole('button', { name: 'Apply price' }));
    await waitFor(() => expect(store('clariva.day-rules.v1')).toMatchObject([{
      listing: 'L1', kind: 'rate', rate: 300, in: iso(start), out: iso(plus(start, 7)), season: 'Festive week', yearly: true,
    }]));

    // Block two nights and require 3-night stays on a later weekend.
    const blockStart = plus(start, 20);
    setRange(blockStart, plus(blockStart, 1));
    await user.click(within(panel).getByRole('checkbox', { name: 'Save as a named season' }));
    await user.click(within(panel).getByRole('radio', { name: 'Block these dates' }));
    await user.click(within(panel).getByRole('button', { name: 'Block dates' }));
    const minStart = plus(start, 30);
    setRange(minStart, plus(minStart, 4));
    await user.click(within(panel).getByRole('radio', { name: 'Set a minimum stay' }));
    fireEvent.change(within(panel).getByLabelText('Minimum nights'), { target: { value: '3' } });
    await user.click(within(panel).getByRole('button', { name: 'Apply minimum stay' }));
    await waitFor(() => expect(store('clariva.day-rules.v1').map((item) => item.kind)).toEqual(['rate', 'block', 'minstay']));
    expect(store('clariva.day-rules.v1')[2]).toMatchObject({ minNights: 3 });

    // The managing agent (Sam, A1) was told about each change.
    const notices = store('clariva.notices.v1').filter((notice) => notice.kind === 'listing-change' && notice.agentId === 'A1');
    expect(notices.length).toBeGreaterThanOrEqual(3);
    expect(notices.at(-1).changes[0]).toMatchObject({ field: 'calendar' });

    // Blocked dates can be opened again, and rules can be removed.
    setRange(blockStart, blockStart);
    await user.click(within(panel).getByRole('button', { name: 'Open blocked dates' }));
    await waitFor(() => expect(store('clariva.day-rules.v1').find((item) => item.kind === 'block')).toMatchObject({ in: iso(plus(blockStart, 1)) }));
    await user.click(within(panel).getByRole('button', { name: /Remove rule: .*3-night minimum/ }));
    await waitFor(() => expect(store('clariva.day-rules.v1').some((item) => item.kind === 'minstay')).toBe(false));
  });

  it('refuses to block nights that already have a booking', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    await user.selectOptions(await screen.findByLabelText('Filter calendar by property'), 'Villa Lagos');
    const panel = await screen.findByRole('region', { name: 'Day controls for Villa Lagos' });
    const booked = RESERVATIONS.find((item) => item.listing === 'L1' && item.status === 'confirmed' && item.out > iso(new Date()));
    const from = booked.in < iso(new Date()) ? iso(new Date()) : booked.in;
    fireEvent.change(within(panel).getByLabelText('Rule start date'), { target: { value: from } });
    await user.click(within(panel).getByRole('button', { name: 'Block dates' }));
    expect((await within(panel).findByRole('alert')).textContent).toMatch(/already have a booking/);
    expect(store('clariva.day-rules.v1') || []).toEqual([]);
  });

  it('shows guests the price breakdown with date-specific prices, and blocks nights an owner closed', async () => {
    const stay = day(2, 10);
    const out = plus(stay, 3);
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((item) => (
      item.id === 'L1' ? { ...item, cleaningFee: 40, cancellationPolicy: 'moderate', minNights: 2 } : item
    ))));
    window.localStorage.setItem('clariva.day-rules.v1', JSON.stringify([
      rule({ kind: 'rate', in: iso(plus(stay, 1)), out: iso(plus(stay, 2)), rate: 300 }),
      rule({ kind: 'block', in: iso(plus(stay, 10)), out: iso(plus(stay, 12)) }),
    ]));
    const user = userEvent.setup();
    render(<App />);
    const form = await openBookingForm(user);
    await openBookingMonth(user, monthName(stay));
    await user.click(dayButton(stay));
    // Policies and the minimum stay are explained before the guest commits.
    expect(within(form).getByText(/Moderate cancellation/)).toBeTruthy();
    expect(within(form).getByText(/Minimum stay for this check-in: 2 nights/)).toBeTruthy();
    // A one-night stay is not selectable when the minimum is two nights.
    expect(dayButton(plus(stay, 1)).disabled).toBe(true);
    await user.click(dayButton(out));
    const breakdown = within(form).getByLabelText('Price breakdown');
    // 220 + 300 + 220 nights + 40 cleaning = 780
    expect(within(breakdown).getByText('Estimated total').nextSibling.textContent).toBe('$780');
    expect(within(breakdown).getByText('Cleaning fee')).toBeTruthy();
    expect(within(breakdown).getByText('$300 × 1 night')).toBeTruthy();

    // Nights the owner closed show as reserved and cannot be chosen.
    const closed = plus(stay, 10);
    expect(closed.getMonth()).toBe(stay.getMonth());
    expect(dayButton(closed).disabled).toBe(true);
  });

  it('confirms an instant-book listing straight away', async () => {
    const stay = day(2, 10);
    const out = plus(stay, 2);
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((item) => (
      item.id === 'L1' ? { ...item, instantBook: true } : item
    ))));
    const user = userEvent.setup();
    render(<App />);
    const form = await openBookingForm(user);
    await openBookingMonth(user, monthName(stay));
    await user.click(dayButton(stay));
    await user.click(dayButton(out));
    await user.click(within(form).getByRole('button', { name: 'Book instantly' }));
    await waitFor(() => expect(store('clariva.reservations.v1').at(-1)).toMatchObject({
      listing: 'L1', in: iso(stay), out: iso(out), status: 'confirmed',
    }));
  });
});
