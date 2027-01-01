import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
const bell = () => screen.getByRole('button', { name: /^Notification center/ });

async function requestStay(user, stay, out) {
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
  await user.click(within(form).getByRole('button', { name: 'Reserve these dates & send request' }));
  await screen.findByText('BOOKING REQUEST');
}

describe('Notifications', () => {
  it('tells the agent and owner about a booking request, and the guest and owner about the decision', async () => {
    const stay = day(2, 10);
    const out = plus(stay, 2);
    const user = userEvent.setup();
    render(<App />);
    await requestStay(user, stay, out);

    // The guest who acted is not notified.
    expect(bell().getAttribute('aria-label')).toBe('Notification center');
    expect(store('clariva.notifications.v1').map((n) => `${n.recipientRole}:${n.category}`).sort()).toEqual(['agent:bookings', 'owner:bookings']);

    // The agent sees an unread badge, opens the center, and the entry takes them to Reservations.
    await role(user, 'Agent');
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread');
    await user.click(bell());
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('1 unread')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /New booking request/ }));
    expect(await screen.findByRole('heading', { name: /Reservations/ })).toBeTruthy();
    expect(bell().getAttribute('aria-label')).toBe('Notification center');

    // Accepting the request notifies the guest and the owner, not the agent.
    const agentRows = screen.getAllByRole('row', { name: /RES-\d+/ });
    const agentRow = agentRows.find((row) => within(row).queryByRole('button', { name: 'Accept' }));
    await user.click(within(agentRow).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(store('clariva.notifications.v1').filter((n) => n.title === 'Booking request accepted').map((n) => n.recipientRole).sort()).toEqual(['client', 'owner']));

    await role(user, 'Client');
    // Client lands on My Stays (client-booking), which automatically marks the booking notification as read.
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notification center'));
    await user.click(bell());
    expect(await screen.findByText('Booking request accepted')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear read' }));
    await waitFor(() => expect(screen.getByText(/Nothing yet/)).toBeTruthy());
  });

  it('respects a person’s settings: a turned-off category creates nothing for them', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Agent');
    await user.click(bell());
    await user.click(await screen.findByRole('button', { name: 'Notification settings' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Bookings and stays' }));
    expect(store('clariva.notif-prefs.v2')).toEqual({ 'agent:A1': { bookings: false } });

    await requestStay(user, day(2, 10), plus(day(2, 10), 2));
    const created = store('clariva.notifications.v1').map((n) => n.recipientRole);
    expect(created).toEqual(['owner']);
    // Settings are per person: the owner's are untouched.
    await role(user, 'Owner');
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread');
  });

  it('records the email and push choices on each notification for later delivery', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(bell());
    await user.click(await screen.findByRole('button', { name: 'Notification settings' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Email' }));
    await requestStay(user, day(2, 10), plus(day(2, 10), 2));
    const toOwner = store('clariva.notifications.v1').find((n) => n.recipientRole === 'owner');
    const toAgent = store('clariva.notifications.v1').find((n) => n.recipientRole === 'agent');
    expect(toOwner.deliver).toEqual({ email: false, push: true });
    expect(toAgent.deliver).toEqual({ email: true, push: true });
  });

  it('notifies about reviews, replies and a field worker joining', async () => {
    window.localStorage.setItem('clariva.notifications.v1', '[]');
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Agent directory' }));
    await user.click(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" }));
    const section = await screen.findByRole('region', { name: 'Reviews of Sam Adeyemi' });
    await user.click(within(section).getByRole('radio', { name: '5 stars' }));
    await user.click(within(section).getByRole('button', { name: 'Post review' }));
    await waitFor(() => expect(store('clariva.notifications.v1')).toMatchObject([{ recipientRole: 'agent', category: 'reviews', title: 'New review from an owner' }]));

    await role(user, 'Agent');
    await user.click(bell());
    expect(await screen.findByText('New review from an owner')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /New review from an owner/ }));
    await user.click(await screen.findByRole('button', { name: 'View my public profile' }));
    const mine = await screen.findByRole('region', { name: 'Reviews of Sam Adeyemi' });
    await user.type(within(mine).getByLabelText('Reply to Adaeze Nwosu'), 'Thank you!');
    await user.click(within(mine).getByRole('button', { name: 'Post reply' }));
    await waitFor(() => expect(store('clariva.notifications.v1').some((n) => n.recipientRole === 'owner' && /replied to your review/.test(n.title))).toBe(true));

    // A worker who joins through an invite tells the owner, even though no one is signed in as the owner.
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Field team' }));
    await user.type(await screen.findByLabelText(/Who is this for/), 'Chinedu');
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    const token = new URL((await screen.findByLabelText('Invite link')).value).searchParams.get('invite');
    cleanup();
    window.history.pushState({}, '', `/?invite=${token}`);
    render(<App />);
    await user.type(await screen.findByLabelText('Your name'), 'Chinedu Obi');
    await user.click(screen.getByRole('button', { name: 'Join team' }));
    await waitFor(() => expect(store('clariva.notifications.v1').some((n) => n.recipientRole === 'owner' && n.title === 'A field worker joined your team')).toBe(true));
    window.history.replaceState({}, '', '/');
  });

  it('notifies the agent of a guest message, and groups repeats until it is read', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 10000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    const buttons = within(dialog).getAllByRole('button');
    await user.click(buttons[buttons.findIndex((b) => b.textContent === 'Book now') + 1]);
    await user.type(await screen.findByRole('textbox', { name: 'Write a message' }), 'Is early check-in possible?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await user.type(screen.getByRole('textbox', { name: 'Write a message' }), 'And parking?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(store('clariva.notifications.v1').filter((n) => n.category === 'messages')).toHaveLength(1));
    expect(store('clariva.notifications.v1')[0]).toMatchObject({ recipientRole: 'agent', recipientId: 'A1', view: 'inbox' });
    await role(user, 'Agent');
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread');
  });

  it('automatically marks matching notifications as read across roles when opening that page', async () => {
    const now = new Date().toISOString();
    window.localStorage.setItem('clariva.notifications.v1', JSON.stringify([
      { id: 'NT-A1', recipientRole: 'agent', recipientId: 'A1', category: 'messages', title: 'Guest ping', body: '', view: 'inbox', createdAt: now, readAt: null },
      { id: 'NT-A2', recipientRole: 'agent', recipientId: 'A1', category: 'bookings', title: 'New request', body: '', view: 'reservations', createdAt: now, readAt: null },
      { id: 'NT-O1', recipientRole: 'owner', recipientId: 'O1', category: 'messages', title: 'On-site reply', body: '', view: 'owner-messages', createdAt: now, readAt: null },
      { id: 'NT-F1', recipientRole: 'field', recipientId: 'F1', category: 'tasks', title: 'Turnover job', body: '', view: 'field-today', createdAt: now, readAt: null },
      { id: 'NT-C1', recipientRole: 'client', recipientId: 'G1', category: 'messages', title: 'Host reply', body: '', view: 'client-messages', createdAt: now, readAt: null },
    ]));
    const user = userEvent.setup();
    render(<App />);

    // Opening Agent Inbox marks only the inbox notification read, keeping reservations unread.
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 2 unread');
    await user.click(screen.getByRole('button', { name: /^Inbox/ }));
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread'));
    expect(store('clariva.notifications.v1').find((n) => n.id === 'NT-A1').readAt).toBeTruthy();
    expect(store('clariva.notifications.v1').find((n) => n.id === 'NT-A2').readAt).toBeNull();

    // Opening Reservations clears the remaining agent notification.
    await user.click(screen.getByRole('button', { name: /^Reservations/ }));
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notification center'));

    // Owner opening On-site chat clears aliased owner-messages notifications.
    await role(user, 'Owner');
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread');
    await user.click(screen.getByRole('button', { name: /^On-site chat/ }));
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notification center'));

    // Field role lands directly on field-today, clearing field-today notifications.
    await role(user, 'On-site');
    await waitFor(() => expect(store('clariva.notifications.v1').find((n) => n.id === 'NT-F1').readAt).toBeTruthy());

    // Client opening Messages clears client-messages notifications.
    await role(user, 'Client');
    expect(bell().getAttribute('aria-label')).toBe('Notification center, 1 unread');
    await user.click(screen.getByRole('button', { name: /^Messages/ }));
    await waitFor(() => expect(bell().getAttribute('aria-label')).toBe('Notification center'));
  });
});
