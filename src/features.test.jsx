import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import { LISTINGS } from './data';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Always mid-month, two months ahead, so check-in and check-out sit in the same date-picker month.
function futureStay(monthsAhead = 2, day = 10, nights = 3) {
  const now = new Date();
  const checkIn = new Date(now.getFullYear(), now.getMonth() + monthsAhead, day);
  const checkOut = new Date(checkIn);
  checkOut.setDate(checkOut.getDate() + nights);
  return { checkIn, checkOut };
}

const monthName = (date) => date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

async function openBookingMonth(user, target) {
  for (let step = 0; step < 24; step += 1) {
    if (screen.getByRole('heading', { level: 3 }).textContent === target) return;
    await user.click(screen.getByRole('button', { name: 'Next month' }));
  }
  throw new Error(`Date picker never reached ${target}`);
}

async function pickDate(user, date) {
  const label = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
}

describe('Agent directory, connections and auto updates', () => {
  it('lets an owner ask an agent to manage a property, the agent accept it, and then tells the agent when the owner edits it', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Owner (O1) asks Sam (A1) to take over Downtown Loft, which Tolu manages today.
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Agent directory' }));
    expect(await screen.findByRole('heading', { name: 'Agent directory' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add more properties for Sam Adeyemi to manage' }));
    const modal = await screen.findByRole('dialog', { name: 'Ask Sam Adeyemi to manage' });
    await user.click(within(modal).getByRole('checkbox', { name: /Downtown Loft/ }));
    await user.click(within(modal).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(store('clariva.agent-links.v1')).toMatchObject([{ ownerId: 'O1', agentId: 'A1', listingIds: ['L4'], status: 'pending' }]));
    expect(await screen.findByText('Waiting for reply')).toBeTruthy();

    // Sam sees the request on the Owner Hub (with a badge) and accepts it.
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /^Owner Hub/ }));
    await user.click(await screen.findByRole('button', { name: 'Accept request from Adaeze Nwosu' }));
    await waitFor(() => {
      expect(store('clariva.listings.v1').find((listing) => listing.id === 'L4').agentId).toBe('A1');
      expect(store('clariva.agent-links.v1')[0].status).toBe('active');
    });

    // The owner changes the rate. Sam gets an automatic notice that says what changed.
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const card = (await screen.findByText('Downtown Loft')).closest('.listing-card');
    await user.click(within(card).getByRole('button', { name: 'Edit listing' }));
    const editor = await screen.findByRole('dialog', { name: 'Edit Downtown Loft' });
    const rate = within(editor).getByLabelText('Nightly rate');
    await user.clear(rate);
    await user.type(rate, '150');
    await user.click(within(editor).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(store('clariva.notices.v1').filter((notice) => notice.kind === 'listing-change')).toMatchObject([
        { listingId: 'L4', ownerId: 'O1', fromRole: 'system', readByAgent: false },
      ]);
    });
    // Tolu (the previous agent) is no longer connected through that listing, but still manages Adaeze's other work? No: only Sam and Tolu-with-links are told.
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /^Notices/ }));
    await user.click(await screen.findByRole('tab', { name: /Auto updates/ }));
    expect(await screen.findByText(/Nightly rate: \$130 → \$150/)).toBeTruthy();
  });

  it('only shows an agent the listings they manage or that belong to owners they are connected to', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    expect(await screen.findByRole('button', { name: 'View listing Villa Lagos' })).toBeTruthy();
    // Downtown Loft belongs to Adaeze, who Sam is connected to: visible but view-only.
    expect(screen.getByRole('button', { name: 'View listing Downtown Loft' })).toBeTruthy();
    expect(screen.getAllByText(/view only/).length).toBeGreaterThan(0);
    // Apartment 4 belongs to an unconnected owner.
    expect(screen.queryByRole('button', { name: 'View listing Apartment 4' })).toBeNull();
  });

  it('hides properties that have no managing agent from guests', async () => {
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((listing) => (listing.id === 'L1' ? { ...listing, agentId: '' } : listing))));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    expect(await screen.findByRole('button', { name: 'Beach House', exact: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Villa Lagos', exact: true })).toBeNull();
  });
});

describe('Hold requests', () => {
  it('lets an agent ask for dates to be held and the owner approve them as an offline reservation', async () => {
    const { checkIn, checkOut } = futureStay(2, 10, 3);
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: 'View listing Villa Lagos' }));
    const details = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    // Agents cannot hold dates themselves on an owner's property: they ask.
    expect(within(details).queryByRole('button', { name: 'Reserve dates for offline client' })).toBeNull();
    await user.click(within(details).getByRole('button', { name: 'Request date hold' }));
    const form = await screen.findByRole('dialog', { name: 'Request a hold for Villa Lagos' });
    await openBookingMonth(user, monthName(checkIn));
    await pickDate(user, checkIn);
    await pickDate(user, checkOut);
    await user.type(within(form).getByLabelText(/Why do you need the hold/), 'Corporate client confirming');
    await user.click(within(form).getByRole('button', { name: 'Send hold request' }));
    await waitFor(() => expect(store('clariva.hold-requests.v1')).toMatchObject([{
      listingId: 'L1', ownerId: 'O1', agentId: 'A1', in: toISODate(checkIn), out: toISODate(checkOut), status: 'pending',
    }]));
    // Nothing is blocked yet.
    expect((store('clariva.reservations.v1') || []).some((reservation) => reservation.offlineBooking)).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: /^Hold requests/ }));
    expect(await screen.findByText('Corporate client confirming', { exact: false })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Approve hold' }));
    await waitFor(() => {
      expect(store('clariva.hold-requests.v1')[0]).toMatchObject({ status: 'approved' });
      expect(store('clariva.reservations.v1').at(-1)).toMatchObject({
        offlineBooking: true, bookedByRole: 'owner', bookedById: 'O1', listing: 'L1', in: toISODate(checkIn), out: toISODate(checkOut), status: 'confirmed',
      });
    });
    // The agent is told about the decision.
    expect(store('clariva.notices.v1').at(-1)).toMatchObject({ kind: 'hold-update', agentId: 'A1', listingId: 'L1' });
  });

  it('lets an owner decline a hold without blocking anything', async () => {
    const { checkIn, checkOut } = futureStay(3, 12, 2);
    window.localStorage.setItem('clariva.hold-requests.v1', JSON.stringify([{
      id: 'HOLD-1', listingId: 'L1', ownerId: 'O1', agentId: 'A1', in: toISODate(checkIn), out: toISODate(checkOut),
      note: 'Maybe a client', status: 'pending', createdAt: new Date().toISOString(), respondedAt: null, responseNote: '', reservationId: null,
    }]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: /^Hold requests/ }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(store('clariva.hold-requests.v1')[0].status).toBe('declined'));
    expect((store('clariva.reservations.v1') || []).some((reservation) => reservation.offlineBooking)).toBe(false);
  });
});

describe('Notices', () => {
  it('shows progress to the owner when the agent starts, replies and finishes a notice', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Notices' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Notice topic' }), 'maintenance');
    await user.type(screen.getByRole('textbox', { name: 'Notice message' }), 'AC is not cooling');
    await user.click(screen.getByRole('checkbox', { name: 'Mark as urgent' }));
    await user.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(store('clariva.notices.v1').at(-1)).toMatchObject({ text: 'AC is not cooling', requestType: 'maintenance', urgent: true, status: 'open', readByAgent: false }));

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    expect(screen.getByRole('button', { name: 'Notices, 1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Notices/ }));
    const card = within((await screen.findByText('AC is not cooling')).closest('article'));
    await user.click(card.getByRole('button', { name: 'Start' }));
    await user.type(card.getByLabelText(/^Reply to Repair needed/), 'Technician booked for Friday');
    await user.click(card.getByRole('button', { name: 'Reply' }));
    await user.click(card.getByRole('button', { name: 'Mark done' }));

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Notices' }));
    await user.click(await screen.findByRole('tab', { name: /Resolved/ }));
    expect(await screen.findByText('Technician booked for Friday')).toBeTruthy();
    expect(screen.getByText('AC is not cooling')).toBeTruthy();
  });
});

describe('Calendars and iCal', () => {
  it('opens every calendar on the current month', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    expect((await screen.findByRole('heading', { level: 2, name: monthName(new Date()) }))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    const next = new Date();
    next.setMonth(next.getMonth() + 1, 1);
    expect(screen.getByRole('heading', { level: 2, name: monthName(next) })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('heading', { level: 2, name: monthName(new Date()) })).toBeTruthy();
  });

  it('lets a guest download all upcoming stays as an .ics file', async () => {
    let captured = null;
    const original = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => { captured = blob; return 'blob:clariva-test'; });
    URL.revokeObjectURL = vi.fn();
    try {
      const user = userEvent.setup();
      render(<App />);
      await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
      await user.click(screen.getByRole('button', { name: 'My Stays' }));
      // Michael (G2) has a current stay at Villa Lagos; Sarah's only stay is already finished.
      fireEvent.change(screen.getByRole('combobox', { name: 'Select client account' }), { target: { value: 'G2' } });
      await user.click(await screen.findByRole('button', { name: 'Add all stays to my calendar' }));
      await waitFor(() => expect(captured).not.toBeNull());
      const text = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(captured);
      });
      expect(text).toContain('BEGIN:VCALENDAR');
      expect(text).toContain('SUMMARY:Stay at Villa Lagos');
      expect(text).not.toContain('SUMMARY:Stay at Apartment 4');
    } finally {
      URL.createObjectURL = original;
    }
  });
});

describe('Field worker view', () => {
  it('only shows homes the worker has jobs at and never shows guest names on jobs', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'On-site', exact: true }));
    expect((await screen.findAllByText(/Your jobs/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Guest: /)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Homes' }));
    expect(await screen.findByText('Villa Lagos')).toBeTruthy();
    expect(screen.getByText('Downtown Loft')).toBeTruthy();
    // Garden Cottage appears only because the agent messaged this worker about it directly.
    expect(screen.getByText('Garden Cottage')).toBeTruthy();
    expect(screen.queryByText('Apartment 4')).toBeNull();
    expect(screen.queryByText('Beach House')).toBeNull();
  });
});

describe('Sub-agent', () => {
  it('lets an owner assign a property to their own sub-agent, who then sees only that owner’s portfolio', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Agent directory' }));
    await user.click(await screen.findByRole('button', { name: 'Manage with my sub-agent' }));
    const modal = await screen.findByRole('dialog', { name: 'Manage properties yourself' });
    await user.click(within(modal).getByRole('checkbox', { name: /Villa Lagos/ }));
    await user.click(within(modal).getByRole('button', { name: 'Assign to my sub-agent' }));
    await waitFor(() => {
      const subagent = store('clariva.subagents.v1')[0];
      expect(subagent).toMatchObject({ isSubagent: true, linkedOwnerId: 'O1' });
      expect(store('clariva.listings.v1').find((listing) => listing.id === 'L1').agentId).toBe(subagent.id);
    });

    // Operate as the sub-agent: only Adaeze's properties are visible, never other owners'.
    await user.click(screen.getByRole('button', { name: 'Dashboard' }));
    await user.click(await screen.findByRole('button', { name: 'Operate as Subagent' }));
    const operate = await screen.findByRole('dialog', { name: /Operate as Subagent/i });
    await user.click(within(operate).getByRole('button', { name: /Activate Subagent|Switch to Subagent/i }));
    expect((await screen.findAllByText(/Operating as Sub-agent/i)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    expect(await screen.findByRole('button', { name: 'View listing Villa Lagos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View listing Downtown Loft' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View listing Beach House' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'View listing Apartment 4' })).toBeNull();
  });
});

describe('Scheduled messages navigation', () => {
  it('opens Scheduled messages from sidebar and shortcuts in both Agent and Owner portals', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Agent sidebar item under Core
    await user.click(screen.getByRole('button', { name: 'Scheduled messages' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scheduled messages' })).toBeTruthy();

    // Agent Inbox shortcut button
    await user.click(screen.getByRole('button', { name: /^Inbox/ }));
    const main = screen.getByRole('main');
    await user.click(within(main).getByRole('button', { name: 'Scheduled messages' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scheduled messages' })).toBeTruthy();

    // Owner sidebar item and Notices shortcut button
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Scheduled messages' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scheduled messages' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Notices' }));
    await user.click(within(screen.getByRole('main')).getByRole('button', { name: 'Scheduled messages' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scheduled messages' })).toBeTruthy();
  });
});

