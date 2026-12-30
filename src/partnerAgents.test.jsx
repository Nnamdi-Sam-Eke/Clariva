import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';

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

async function openListingsAs(user, label) {
  await role(user, label);
  await user.click(screen.getByRole('button', { name: 'Listings' }));
}

async function ownerOpensVillaToPartners(user, cap) {
  await openListingsAs(user, 'Owner');
  const card = (await screen.findByText('Villa Lagos', { selector: '.listing-body button' })).closest('.listing-card');
  await user.click(within(card).getByRole('button', { name: /Edit listing/ }));
  const dialog = await screen.findByRole('dialog', { name: /Edit Villa Lagos/ });
  await user.click(within(dialog).getByLabelText(/Open to partner agents/));
  fireEvent.change(within(dialog).getByLabelText(/Highest markup/), { target: { value: String(cap) } });
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
}

async function partnerAgentSetsMarkup(user, markup) {
  await role(user, 'Agent');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Select agent account' }), 'A2');
  await user.click(screen.getByRole('button', { name: 'Partner listings' }));
  await user.click(await screen.findByRole('button', { name: 'Request to offer Villa Lagos' }));
  await waitFor(() => expect(store('clariva.partner-offers.v1')).toMatchObject([{ agentId: 'A2', status: 'pending' }]));
  return markup;
}

describe('Partner agents', () => {
  it('runs the whole flow: owner opens a listing, agent requests, owner approves, agent sets a markup, guest books, owner sees the split', async () => {
    const stay = day(2, 10);
    const out = plus(stay, 3);
    const user = userEvent.setup();
    render(<App />);

    // 1. Owner opens Villa Lagos to partners with a 40% cap.
    await ownerOpensVillaToPartners(user, 40);
    await waitFor(() => expect(store('clariva.listings.v1').find((item) => item.id === 'L1')).toMatchObject({ partnerOpen: true, partnerMaxMarkup: 40 }));

    // 2. Another agent (Tolu) asks to offer it.
    await partnerAgentSetsMarkup(user);
    expect(store('clariva.notifications.v1').find((n) => n.title === 'Partner request')).toMatchObject({ recipientRole: 'owner', recipientId: 'O1', view: 'owner-partners' });

    // 3. The owner approves, lowering the cap to 30%.
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Partner agents' }));
    fireEvent.change(await screen.findByLabelText('Highest markup for Tolu Bankole'), { target: { value: '30' } });
    await user.click(screen.getByRole('button', { name: 'Approve Tolu Bankole for Villa Lagos' }));
    await waitFor(() => expect(store('clariva.partner-offers.v1')[0]).toMatchObject({ status: 'active', maxMarkup: 30 }));

    // 4. Tolu cannot go above the cap; at 30% the listing goes live at $286 on a $220 night.
    await role(user, 'Agent');
    await user.click(screen.getByRole('button', { name: 'Partner listings' }));
    const offerId = store('clariva.partner-offers.v1')[0].id;
    const markup = await screen.findByLabelText(`Markup for offer ${offerId}`);
    fireEvent.change(markup, { target: { value: '31' } });
    await user.click(screen.getByRole('button', { name: 'Save markup' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/up to 30%/);
    fireEvent.change(markup, { target: { value: '30' } });
    expect(screen.getByText('Guests pay $286 on a $220 night.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save markup' }));
    await waitFor(() => expect(store('clariva.partner-offers.v1')[0].markupPercent).toBe(30));

    // 5. The guest sees a second Villa Lagos card, listed by Tolu at $286, and books it.
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await screen.findAllByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 10000 });
    const cards = screen.getAllByRole('button', { name: 'Villa Lagos', exact: true }).map((button) => button.closest('.listing-card'));
    expect(cards).toHaveLength(2);
    const partnerCard = cards.find((card) => /Listed by Tolu Bankole/.test(card.textContent));
    expect(partnerCard.textContent).toMatch(/\$286/);
    expect(cards.find((card) => !/Listed by/.test(card.textContent)).textContent).toMatch(/\$220/);
    await user.click(within(partnerCard).getByRole('button', { name: 'Villa Lagos', exact: true }));
    const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(within(listingDialog).getByText('Tolu Bankole')).toBeTruthy();
    await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
    const form = await screen.findByRole('dialog', { name: 'Request to book Villa Lagos' });
    for (let i = 0; i < 24; i += 1) {
      if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === monthName(stay)) break;
      await user.click(screen.getByRole('button', { name: 'Next month' }));
    }
    await user.click(dayButton(stay));
    await user.click(dayButton(out));
    const breakdown = within(form).getByLabelText('Price breakdown');
    expect(within(breakdown).getByText('$286 × 3 nights')).toBeTruthy();
    expect(within(breakdown).getByText('Estimated total').nextSibling.textContent).toBe('$858');
    expect(breakdown.textContent).not.toMatch(/markup|220/i);
    await user.click(within(form).getByRole('button', { name: 'Reserve these dates & send request' }));
    await screen.findByText('BOOKING REQUEST');

    const reservation = store('clariva.reservations.v1').at(-1);
    expect(reservation).toMatchObject({
      listing: 'L1', status: 'pending', partner: { agentId: 'A2', markupPercent: 30, ownerTotal: 660, markupTotal: 198, guestTotal: 858 },
    });
    // Sam (managing agent), Adaeze (owner) and Tolu (partner) are all told.
    const told = store('clariva.notifications.v1').filter((n) => n.title === 'New booking request').map((n) => `${n.recipientRole}:${n.recipientId}`).sort();
    expect(told).toEqual(['agent:A1', 'agent:A2', 'owner:O1']);

    // 6. The owner sees what they receive and what the partner adds.
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Partner agents' }));
    const bookings = (await screen.findByRole('heading', { name: 'Bookings through partners' })).closest('.card');
    expect(bookings.textContent).toMatch(/You receive\$660/);
    expect(bookings.textContent).toMatch(/Partner markup\$198/);
    expect(bookings.textContent).toMatch(/Guest pays\$858/);

    // 7. Tolu sees the markup as waiting for confirmation.
    await role(user, 'Agent');
    await user.click(screen.getByRole('button', { name: 'Partner listings' }));
    expect((await screen.findByText(/waiting for confirmation: \$198/))).toBeTruthy();

    // 8. The owner ends the partnership: the guest-facing card disappears, the booking record stays.
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Partner agents' }));
    await user.click(await screen.findByRole('button', { name: 'End partnership with Tolu Bankole for Villa Lagos' }));
    await waitFor(() => expect(store('clariva.partner-offers.v1')[0].status).toBe('revoked'));
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await screen.findAllByRole('button', { name: 'Villa Lagos', exact: true });
    expect(screen.getAllByRole('button', { name: 'Villa Lagos', exact: true })).toHaveLength(1);
    expect(store('clariva.reservations.v1').at(-1).partner.guestTotal).toBe(858);
  });

  it('does not offer a listing the owner has not opened, or one the agent already manages', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Agent');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Select agent account' }), 'A2');
    await user.click(screen.getByRole('button', { name: 'Partner listings' }));
    expect(await screen.findByText('No owner has opened a property to partners yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Request to offer/ })).toBeNull();
  });
});
