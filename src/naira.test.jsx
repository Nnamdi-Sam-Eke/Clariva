import {
  fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { LISTINGS, RESERVATIONS } from './data';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');
const day = (monthsAhead, dayOfMonth) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + monthsAhead, dayOfMonth);
};
const plus = (date, count) => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };
const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const dayButton = (date) => screen.getByRole('button', {
  name: new RegExp(`^${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`),
});
const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));

/** The demo listings (dollars, no currency saved) plus one naira studio that belongs to owner O1. */
const LEKKI = {
  id: 'LN1',
  name: 'Lekki Studio',
  type: 'Studio',
  occ: '0%',
  rate: 50000,
  currency: 'NGN',
  cleaningFee: 10000,
  ownerId: 'O1',
  agentId: 'A1',
  location: 'Lekki',
  published: true,
  photos: [{ type: 'placeholder', label: 'Living room' }],
};
function seedNairaListing() {
  window.localStorage.setItem('clariva.listings.v1', JSON.stringify([...LISTINGS, LEKKI]));
}

describe('Naira pricing', () => {
  it('shows each listing in its own currency and lets guests filter by currency', async () => {
    seedNairaListing();
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    const lekki = (await screen.findByRole('button', { name: 'Lekki Studio', exact: true }, { timeout: 10000 })).closest('.listing-card');
    const villa = screen.getByRole('button', { name: 'Villa Lagos', exact: true }).closest('.listing-card');
    expect(within(lekki).getByText('₦50,000')).toBeTruthy();
    expect(within(villa).getByText('$220')).toBeTruthy();

    // A price limit is only compared inside one currency.
    fireEvent.change(screen.getByLabelText('Max price / night'), { target: { value: '60000' } });
    expect(screen.getByText(/Choose a currency to apply the price limit/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Villa Lagos', exact: true })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'NGN' } });
    expect(screen.getByRole('button', { name: 'Lekki Studio', exact: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Villa Lagos', exact: true })).toBeNull();
    fireEvent.change(screen.getByLabelText('Max price / night'), { target: { value: '40000' } });
    expect(screen.queryByRole('button', { name: 'Lekki Studio', exact: true })).toBeNull();
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'USD' } });
    fireEvent.change(screen.getByLabelText('Max price / night'), { target: { value: '250' } });
    expect(screen.getByRole('button', { name: 'Villa Lagos', exact: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lekki Studio', exact: true })).toBeNull();
  });

  it('quotes and saves a booking in naira', async () => {
    seedNairaListing();
    const stay = day(2, 12);
    const out = plus(stay, 2);
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(await screen.findByRole('button', { name: 'Lekki Studio', exact: true }, { timeout: 10000 }));
    const drawer = await screen.findByRole('dialog', { name: 'Lekki Studio' });
    expect(within(drawer).getByText('₦50,000/night')).toBeTruthy();
    expect(within(drawer).getByText(/Cleaning fee ₦10,000/)).toBeTruthy();
    await user.click(within(drawer).getByRole('button', { name: 'Book now' }));
    const form = await screen.findByRole('dialog', { name: 'Request to book Lekki Studio' });
    for (let i = 0; i < 24; i += 1) {
      if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === monthName(stay)) break;
      await user.click(screen.getByRole('button', { name: 'Next month' }));
    }
    await user.click(dayButton(stay));
    await user.click(dayButton(out));
    const breakdown = within(form).getByLabelText('Price breakdown');
    expect(within(breakdown).getByText('₦50,000 × 2 nights')).toBeTruthy();
    expect(within(breakdown).getByText('Cleaning fee').nextSibling.textContent).toBe('₦10,000');
    expect(within(breakdown).getByText('Estimated total').nextSibling.textContent).toBe('₦110,000');
    await user.click(within(form).getByRole('button', { name: 'Reserve these dates & send request' }));
    await waitFor(() => expect(store('clariva.reservations.v1').at(-1)).toMatchObject({ listing: 'LN1', currency: 'NGN' }));
  });

  it('sums an owner’s money per currency and never mixes naira with dollars', async () => {
    seedNairaListing();
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify([
      ...RESERVATIONS,
      {
        id: 'RES-90001', guest: 'G1', listing: 'LN1', in: '2030-01-10', out: '2030-01-13', channel: 'Direct', status: 'confirmed', paid: 125000, paidStatus: 'Paid', currency: 'NGN', request: '—', tasks: [],
      },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    const revenue = (await screen.findByText('Revenue collected')).closest('.kpi');
    expect(revenue.textContent).toContain('₦125,000 + $3,080');
    expect(within(revenue).getByText(/pending payout/).textContent).toBe('$0 pending payout');

    await user.click(screen.getByRole('button', { name: 'Financials' }));
    const row = (await screen.findByText('RES-90001')).closest('tr');
    expect(within(row).getByText('₦125,000')).toBeTruthy();
    expect(within(row).getByText('₦18,750')).toBeTruthy();
    expect(within(row).getByText('₦106,250')).toBeTruthy();
    const dollarRow = screen.getByText('RES-10482').closest('tr');
    expect(within(dollarRow).getByText('$1,240')).toBeTruthy();
  });

  it('locks the currency once a property has bookings, and keeps older listings in dollars', async () => {
    seedNairaListing();
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Listings' }));

    // Villa Lagos was saved before currencies existed: it is dollars, and it has bookings.
    let card = (await screen.findByText('Villa Lagos', { selector: '.listing-body button' })).closest('.listing-card');
    expect(within(card).getByText('$220/night')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: /Edit listing/ }));
    let dialog = await screen.findByRole('dialog', { name: /Edit Villa Lagos/ });
    expect(within(dialog).getByLabelText('Currency').value).toBe('USD');
    expect(within(dialog).getByLabelText('Currency').disabled).toBe(true);
    expect(within(dialog).getByText(/currency is locked/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(store('clariva.listings.v1').find((item) => item.id === 'L1')).toMatchObject({ currency: 'USD', rate: 220 }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Edit Villa Lagos/ })).toBeNull());

    // The naira studio has no bookings yet, so its currency can still change.
    card = screen.getByText('Lekki Studio', { selector: '.listing-body button' }).closest('.listing-card');
    expect(within(card).getByText('₦50,000/night')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: /Edit listing/ }));
    dialog = await screen.findByRole('dialog', { name: /Edit Lekki Studio/ });
    expect(within(dialog).getByLabelText('Currency').disabled).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Nightly rate'), { target: { value: '60000000' } });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('status')).textContent).toContain('between ₦1 and ₦50,000,000');
    fireEvent.change(within(dialog).getByLabelText('Currency'), { target: { value: 'USD' } });
    fireEvent.change(within(dialog).getByLabelText('Nightly rate'), { target: { value: '150000' } });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('between $1 and $100,000'));
    fireEvent.change(within(dialog).getByLabelText('Nightly rate'), { target: { value: '120' } });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(store('clariva.listings.v1').find((item) => item.id === 'LN1')).toMatchObject({ currency: 'USD', rate: 120 }));
  });
});
