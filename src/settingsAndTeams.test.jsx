import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { RESERVATIONS } from './data';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');
const day = (monthsAhead, dayOfMonth) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + monthsAhead, dayOfMonth);
};
const plus = (date, count) => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const dayButton = (date) => screen.getByRole('button', {
  name: new RegExp(`^${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`),
});
const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));

describe('Settings for owners, guests and field workers', () => {
  it('lets an owner save their profile and defaults, and new listings start from those defaults', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const profile = await screen.findByRole('form', { name: 'Your profile' });
    const name = within(profile).getByLabelText('Display name');
    await user.clear(name);
    await user.type(name, 'Adaeze N.');
    await user.type(within(profile).getByLabelText('Location'), 'Lekki, Lagos');
    await user.click(within(profile).getByRole('button', { name: 'Save profile' }));
    expect((await within(profile).findByRole('status')).textContent).toBe('Profile saved.');
    expect(store('clariva.profiles.v1')['owner:O1']).toMatchObject({ name: 'Adaeze N.', location: 'Lekki, Lagos' });

    const defaults = screen.getByRole('form', { name: 'New listing defaults' });
    fireEvent.change(within(defaults).getByLabelText('Minimum stay (nights)'), { target: { value: '0' } });
    await user.click(within(defaults).getByRole('button', { name: 'Save defaults' }));
    expect((await within(defaults).findByRole('alert')).textContent).toMatch(/Minimum stay/);
    fireEvent.change(within(defaults).getByLabelText('Nightly price'), { target: { value: '90' } });
    fireEvent.change(within(defaults).getByLabelText('Cleaning fee'), { target: { value: '15' } });
    fireEvent.change(within(defaults).getByLabelText('Minimum stay (nights)'), { target: { value: '3' } });
    fireEvent.change(within(defaults).getByLabelText('Cancellation policy'), { target: { value: 'strict' } });
    await user.click(within(defaults).getByRole('button', { name: 'Save defaults' }));
    await waitFor(() => expect(store('clariva.agent-settings.v1').O1.listingDefaults).toEqual({
      rate: 90, currency: 'NGN', cleaningFee: 15, minNights: 3, cancellationPolicy: 'strict', instantBook: false,
    }));

    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: '+ Add listing' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add listing' });
    expect(within(dialog).getByLabelText('Currency').value).toBe('NGN');
    expect(within(dialog).getByLabelText(/Nightly rate/).value).toBe('90');
    expect(within(dialog).getByLabelText(/Cleaning fee/).value).toBe('15');
    expect(within(dialog).getByLabelText(/Standard minimum stay/).value).toBe('3');
    expect(within(dialog).getByLabelText('Cancellation policy').value).toBe('strict');
  });

  it('gives guests a Settings page with their profile and a data download', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const profile = await screen.findByRole('form', { name: 'Your profile' });
    expect(within(profile).getByLabelText('Display name').value).toBe('Sarah Johnson');
    expect(screen.queryByRole('form', { name: 'New listing defaults' })).toBeNull();
    await user.type(within(profile).getByLabelText('About you'), 'Travel for work');
    await user.click(within(profile).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(store('clariva.profiles.v1')['client:G1']).toMatchObject({ bio: 'Travel for work' }));
    await user.click(screen.getByRole('button', { name: 'Download my data' }));
    expect(screen.getByRole('region', { name: 'Your data' })).toBeTruthy();
  });

  it('lets a field worker leave a team: the link goes, that team’s jobs are released, other jobs stay, the owner is told', async () => {
    const l1 = RESERVATIONS.find((item) => item.listing === 'L1');
    const l2 = RESERVATIONS.find((item) => item.listing === 'L2');
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify(RESERVATIONS.map((item) => {
      if (item.id === l1.id) return { ...item, tasks: [{ t: 'Turnover clean', assignee: 'F1' }] };
      if (item.id === l2.id) return { ...item, tasks: [{ t: 'Key handover', assignee: 'F1' }] };
      return item;
    })));
    window.localStorage.setItem('clariva.field-links.v1', JSON.stringify([
      { id: 'FL-1', principalRole: 'owner', principalId: 'O1', staffId: 'F1', createdAt: '2026-11-01T00:00:00.000Z' },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'On-site');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const teams = await screen.findByRole('region', { name: 'My teams' });
    expect(within(teams).getByText(/Adaeze Nwosu’s team/)).toBeTruthy();
    await user.click(within(teams).getByRole('button', { name: 'Leave Adaeze Nwosu’s team' }));
    expect(within(teams).getByText(/Open jobs from this team go back to them/)).toBeTruthy();
    await user.click(within(teams).getByRole('button', { name: 'Stay' }));
    expect(store('clariva.field-links.v1')).toHaveLength(1);
    await user.click(within(teams).getByRole('button', { name: 'Leave Adaeze Nwosu’s team' }));
    await user.click(within(teams).getByRole('button', { name: 'Confirm leaving Adaeze Nwosu’s team' }));

    await waitFor(() => expect(store('clariva.field-links.v1')).toEqual([]));
    const saved = store('clariva.reservations.v1');
    expect(saved.find((item) => item.id === l1.id).tasks[0].assignee).toBeUndefined();
    expect(saved.find((item) => item.id === l2.id).tasks[0].assignee).toBe('F1');
    const told = store('clariva.notifications.v1').find((n) => n.title === 'A field worker left your team');
    expect(told).toMatchObject({ recipientRole: 'owner', recipientId: 'O1', view: 'owner-field-team' });
    expect(told.body).toMatch(/\d+ open jobs? returned to you/);
    expect(await within(teams).findByText(/haven’t joined a team/)).toBeTruthy();
  });

  it('also releases a worker’s jobs and tells them when an owner removes them', async () => {
    const l1 = RESERVATIONS.find((item) => item.listing === 'L1');
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify(RESERVATIONS.map((item) => (
      item.id === l1.id ? { ...item, tasks: [{ t: 'Turnover clean', assignee: 'F1' }] } : item
    ))));
    window.localStorage.setItem('clariva.field-links.v1', JSON.stringify([
      { id: 'FL-1', principalRole: 'owner', principalId: 'O1', staffId: 'F1', createdAt: '2026-11-01T00:00:00.000Z' },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Field team' }));
    await user.click(await screen.findByRole('button', { name: 'Remove Bisi Okonkwo from my team' }));
    await waitFor(() => expect(store('clariva.field-links.v1')).toEqual([]));
    expect(store('clariva.reservations.v1').find((item) => item.id === l1.id).tasks[0].assignee).toBeUndefined();
    expect(store('clariva.notifications.v1').find((n) => n.title === 'You were removed from a team')).toMatchObject({ recipientRole: 'field', recipientId: 'F1' });
  });
});

describe('Cancellation terms', () => {
  it('shows a guest the cancellation terms when booking, on My Stays, and to the agent with a cancellation request', async () => {
    const stay = day(2, 20);
    const out = plus(stay, 2);
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 10000 }));
    const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
    const form = await screen.findByRole('dialog', { name: 'Request to book Villa Lagos' });
    for (let i = 0; i < 24; i += 1) {
      if (screen.getByRole('heading', { level: 3, name: /\d{4}$/ }).textContent === monthName(stay)) break;
      await user.click(screen.getByRole('button', { name: 'Next month' }));
    }
    await user.click(dayButton(stay));
    await user.click(dayButton(out));
    const before = plus(stay, -1).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    expect(within(form).getByLabelText('Cancellation terms').textContent).toBe(`Free cancellation until ${before}`);
    await user.click(within(form).getByRole('button', { name: 'Reserve these dates & send request' }));
    await screen.findByText('BOOKING REQUEST');
    expect(screen.getByText(`Free cancellation until ${before} · Flexible policy`)).toBeTruthy();
    expect(store('clariva.reservations.v1').at(-1).bookedAt).toBeTruthy();

    // The agent confirms; the guest asks to cancel and sees the terms again.
    await role(user, 'Agent');
    await user.click(screen.getByRole('button', { name: /^Reservations/ }));
    // The Reservations view loads lazily, so wait for the row rather than reading it straight away.
    let agentRow;
    await waitFor(() => {
      agentRow = screen.getAllByRole('row', { name: /RES-\d+/ }).find((row) => within(row).queryByRole('button', { name: 'Accept' }));
      expect(agentRow).toBeTruthy();
    }, { timeout: 10000 });
    await user.click(within(agentRow).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(store('clariva.reservations.v1').at(-1).status).toBe('confirmed'));
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'My Stays' }));
    await user.click(await screen.findByRole('button', { name: 'Request cancellation' }));
    expect(screen.getByText(`Free cancellation until ${before} · Flexible policy.`)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send cancellation request' }));
    await waitFor(() => expect(store('clariva.reservations.v1').at(-1).clientAction).toMatchObject({
      type: 'cancellation', policy: { status: 'free', freeUntil: iso(plus(stay, -1)), policy: 'flexible' },
    }));

    // The agent sees whether it is inside the free window.
    await role(user, 'Agent');
    await user.click(screen.getByRole('button', { name: /^Reservations/ }));
    expect(await screen.findByText(new RegExp(`Free cancellation until ${before} \\(Flexible policy\\)`))).toBeTruthy();
    cleanup();
  });
});
