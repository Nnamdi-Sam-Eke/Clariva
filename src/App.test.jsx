import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import { LISTINGS, RESERVATIONS } from './data';

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getFutureStay() {
  const checkIn = new Date();
  checkIn.setHours(0, 0, 0, 0);
  checkIn.setDate(checkIn.getDate() + 60);
  // Keep the whole stay inside one calendar month so the date picker shows every night on one page
  // (otherwise the test would fail whenever today is 60 days before a month-end).
  const lastDay = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  if (checkIn.getDate() + 4 > lastDay(checkIn)) checkIn.setDate(checkIn.getDate() + 10);
  const checkOut = new Date(checkIn);
  checkOut.setDate(checkOut.getDate() + 4);
  return { checkIn, checkOut };
}

function isoOffsetFromToday(offset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return toISODate(date);
}

function monthName(date) {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function calendarPagesTo(date) {
  // The calendar is a month view that opens on today's month.
  const now = new Date();
  return Math.max(0, (date.getFullYear() - now.getFullYear()) * 12 + (date.getMonth() - now.getMonth()));
}

async function openBookingForm(user) {
  await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
  await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
  await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 10000 }));
  const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
  await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
  return screen.findByRole('dialog', { name: 'Request to book Villa Lagos' });
}

async function openBookingMonth(user, targetMonthName) {
  for (let monthAdvance = 0; monthAdvance < 24; monthAdvance += 1) {
    if (screen.getByRole('heading', { level: 3 }).textContent === targetMonthName) return;
    await user.click(screen.getByRole('button', { name: 'Next month' }));
  }
  throw new Error(`Booking calendar did not reach ${targetMonthName}.`);
}

async function selectDate(user, date) {
  const label = date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
}

async function submitBookingRequest(user, formDialog, checkIn, checkOut) {
  await openBookingMonth(user, monthName(checkIn));
  await selectDate(user, checkIn);
  await selectDate(user, checkOut);
  await user.click(within(formDialog).getByRole('button', { name: 'Reserve these dates & send request' }));
  await screen.findByText('BOOKING REQUEST');
}

describe('Clariva app workflows', () => {
  it('submits and reloads a pending booking request', async () => {
    const user = userEvent.setup();
    const app = render(<App />);
    const formDialog = await openBookingForm(user);
    const { checkIn, checkOut } = getFutureStay();

    await openBookingMonth(user, monthName(checkIn));
    await selectDate(user, checkIn);
    await selectDate(user, checkOut);
    fireEvent.change(within(formDialog).getByLabelText('Guests'), { target: { value: '2' } });
    await user.type(within(formDialog).getByLabelText('Special requests (optional)'), 'Late arrival');
    await user.click(within(formDialog).getByRole('button', { name: 'Reserve these dates & send request' }));

    expect(await screen.findByText('BOOKING REQUEST')).toBeTruthy();
    expect(screen.getByText(/Pending confirmation/)).toBeTruthy();
    expect(screen.queryByText('Digital door code')).toBeNull();
    const statusEl = await screen.findByRole('status');
    expect(statusEl.textContent).toMatch(/Dates reserved for RES-\d+\. The booking request is pending confirmation\./);
    const matchedId = statusEl.textContent.match(/RES-\d+/)[0];
    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem('clariva.reservations.v1'));
      expect(saved.at(-1)).toMatchObject({
        id: matchedId,
        guest: 'G1',
        listing: 'L1',
        in: toISODate(checkIn),
        out: toISODate(checkOut),
        status: 'pending',
        dateReserved: true,
        guestCount: 2,
        request: 'Late arrival',
      });

    });

    app.unmount();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText('BOOKING REQUEST')).toBeTruthy();
    expect(screen.getByText(/Pending confirmation/)).toBeTruthy();

    fireEvent.change(screen.getByRole('combobox', { name: 'Select client account' }), { target: { value: 'G2' } });
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(screen.getByRole('button', { name: 'Villa Lagos', exact: true }));
    const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
    await openBookingMonth(user, monthName(checkIn));
    const lastReservedNight = new Date(checkOut);
    lastReservedNight.setDate(lastReservedNight.getDate() - 1);
    expect(screen.getByRole('button', { name: new RegExp(`^${checkIn.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, reserved`) }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: new RegExp(`^${lastReservedNight.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, reserved`) }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: new RegExp(`^${checkOut.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`) }).disabled).toBe(false);
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    for (let index = 0; index < calendarPagesTo(checkIn); index += 1) {
      await user.click(await screen.findByRole('button', { name: 'Next month' }));
    }
    const shortDate = (date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    expect(await screen.findByRole('button', {
      name: new RegExp(`Reserved, Villa Lagos, ${shortDate(checkIn)} to ${shortDate(checkOut)}, pending`),
    })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(await screen.findByRole('button', {
      name: new RegExp(`Sarah Johnson · [A-Za-z.]+ · Pending, Villa Lagos, ${shortDate(checkIn)} to ${shortDate(checkOut)}, pending`),
    })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const requestRow = await screen.findByRole('row', { name: new RegExp(matchedId) });
    await user.click(within(requestRow).getByRole('button', { name: '$0' }));
    const reservationDialog = await screen.findByRole('dialog', { name: `Reservation ${matchedId}` });
    expect(within(reservationDialog).getByText('2 guests')).toBeTruthy();
  }, 15000);

  it('lets a guest message a listing agent and close or reopen the chat', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }));

    const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    const listingButtons = within(listingDialog).getAllByRole('button');
    const bookIndex = listingButtons.findIndex((button) => button.textContent === 'Book now');
    expect(listingButtons[bookIndex + 1].textContent).toBe('Message agent');
    await user.click(listingButtons[bookIndex + 1]);
    expect(await screen.findByRole('heading', { name: 'Messages' })).toBeTruthy();

    await user.type(screen.getByRole('textbox', { name: 'Write a message' }), 'Question about Villa Lagos');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findAllByText('Question about Villa Lagos')).toHaveLength(2);
    expect(screen.getByText('About Villa Lagos')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Close chat with Sam Adeyemi' }));
    const reopen = await screen.findByRole('button', { name: 'Open chat with Sam Adeyemi' });
    await user.click(reopen);
    expect(screen.getAllByText('Question about Villa Lagos').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Inbox/ }));
    expect((await screen.findAllByText('Question about Villa Lagos')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Close chat with Sarah Johnson' }));
    expect(await screen.findByRole('button', { name: 'Open chat with Sarah Johnson' })).toBeTruthy();
  });

  it('lets a listing owner hold offline dates and hides the booking identity from clients', async () => {
    const { checkIn, checkOut } = getFutureStay();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const listingPhoto = await screen.findByRole('button', { name: 'View listing Villa Lagos' });
    await user.click(listingPhoto);
    const details = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(details).getByRole('button', { name: 'Reserve dates for offline client' }));
    const offlineForm = await screen.findByRole('dialog', { name: 'Reserve dates for Villa Lagos' });
    await openBookingMonth(user, monthName(checkIn));
    await selectDate(user, checkIn);
    await selectDate(user, checkOut);
    await user.type(within(offlineForm).getByLabelText('Offline guest name (optional)'), 'Offline guest test');
    await user.click(within(offlineForm).getByRole('button', { name: 'Book now / reserve dates' }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem('clariva.reservations.v1'));
      expect(saved.at(-1)).toMatchObject({
        guest: 'offline',
        offlineGuestName: 'Offline guest test',
        offlineBooking: true,
        bookedByRole: 'owner',
        bookedById: 'O1',
        listing: 'L1',
        in: toISODate(checkIn),
        out: toISODate(checkOut),
        status: 'confirmed',
        channel: 'Offline',
      });
    });
    expect(screen.getByRole('status').textContent).toContain('Dates reserved for an offline client');

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    for (let index = 0; index < calendarPagesTo(checkIn); index += 1) {
      await user.click(await screen.findByRole('button', { name: 'Next month' }, { timeout: 10000 }));
    }
    const agentHold = screen.getByRole('button', { name: new RegExp(`Offline hold · Adaeze Nwosu.*Villa Lagos,`) });
    expect(agentHold).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    const clientHold = screen.getByRole('button', { name: new RegExp(`Reserved, Villa Lagos,`) });
    expect(clientHold.getAttribute('aria-label')).not.toContain('Adaeze');
    expect(clientHold.getAttribute('aria-label')).not.toContain('Offline guest test');

    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(screen.getByRole('button', { name: 'Villa Lagos', exact: true }));
    const clientListing = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(within(clientListing).queryByText(/Posted by|Adaeze Nwosu|managed by Sam Adeyemi/i)).toBeNull();
    await user.click(within(clientListing).getByRole('button', { name: 'Book now' }));
    await openBookingMonth(user, monthName(checkIn));
    const dayName = checkIn.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName}, reserved`) }).disabled).toBe(true);
  }, 25000);

  it('saves listing perks and guest-guide details, then accepts a review for a completed stay', async () => {
    const tomorrow = isoOffsetFromToday(1);
    const checkout = isoOffsetFromToday(4);
    const listings = LISTINGS.map((listing) => (
      listing.id === 'L1'
        ? { ...listing, amenities: [], guestGuide: {} }
        : listing
    ));
    const reservations = [
      ...RESERVATIONS,
      {
        id: 'RES-22301',
        guest: 'G1',
        listing: 'L1',
        in: tomorrow,
        out: checkout,
        channel: 'Direct',
        status: 'confirmed',
        paid: 660,
        paidStatus: 'Paid',
        request: '—',
        guestCount: 2,
        tasks: [],
      },
    ];
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(listings));
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify(reservations));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const listingCard = (await screen.findByText('Villa Lagos')).closest('.listing-card');
    await user.click(within(listingCard).getByRole('button', { name: 'Edit listing' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Edit Villa Lagos' });
    await user.type(within(editDialog).getByLabelText(/Amenities/), 'Wi-Fi{Enter}Snooker table{Enter}Large pool');
    await user.type(within(editDialog).getByLabelText('Check-in instructions'), 'Collect keys from the lockbox.');
    await user.type(within(editDialog).getByLabelText('Check-out instructions'), 'Leave keys on the entry table.');
    await user.type(within(editDialog).getByLabelText('Wi-Fi network'), 'Clariva Guest');
    await user.type(within(editDialog).getByLabelText('Wi-Fi password'), 'poolside-secret');
    await user.type(within(editDialog).getByLabelText('Arrival and access details'), 'Use the side entrance.');
    await user.type(within(editDialog).getByLabelText('House rules'), 'No smoking indoors.');
    await user.type(within(editDialog).getByLabelText('Local tips'), 'Try the waterfront market.');
    await user.click(within(editDialog).getByRole('button', { name: 'Save changes' }));
    expect(JSON.parse(window.localStorage.getItem('clariva.listings.v1')).find((listing) => listing.id === 'L1')).toMatchObject({
      amenities: ['Wi-Fi', 'Snooker table', 'Large pool'],
      guestGuide: {
        checkIn: 'Collect keys from the lockbox.',
        checkOut: 'Leave keys on the entry table.',
        wifiName: 'Clariva Guest',
        wifiPassword: 'poolside-secret',
        instructions: 'Use the side entrance.',
        houseRules: 'No smoking indoors.',
        localTips: 'Try the waterfront market.',
      },
    });

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'My Stays' }));
    const upcomingStay = within(screen.getByText('RES-22301').closest('article'));
    await user.click(upcomingStay.getByText('Guest guide'));
    expect(upcomingStay.getByText('Clariva Guest')).toBeTruthy();
    expect(upcomingStay.getByText('poolside-secret')).toBeTruthy();
    expect(upcomingStay.getByText('Collect keys from the lockbox.')).toBeTruthy();
    // G3 has no stay at this listing, so the guide (and its Wi-Fi password) must stay hidden.
    fireEvent.change(screen.getByRole('combobox', { name: 'Select client account' }), { target: { value: 'G3' } });
    expect(screen.queryByText('poolside-secret')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Select client account' }), { target: { value: 'G1' } });

    const pastStay = within(screen.getByText('RES-10482').closest('article'));
    await user.click(pastStay.getByRole('button', { name: 'Leave a review' }));
    await user.type(pastStay.getByLabelText('Your review'), 'Wonderful stay and thoughtful host.');
    await user.click(pastStay.getByRole('button', { name: 'Submit review' }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('clariva.reviews.v1'))).toMatchObject([{
      reservationId: 'RES-10482',
      guest: 'G1',
      listing: 'L1',
      rating: 5,
      comment: 'Wonderful stay and thoughtful host.',
    }]));

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }));
    const details = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(within(details).getByText(/5.0\/5/)).toBeTruthy();
    expect(within(details).getByText('Wonderful stay and thoughtful host.')).toBeTruthy();
    const resizeHandle = within(details).getByRole('separator', { name: 'Resize listing details panel' });
    const previousWidth = Number(resizeHandle.getAttribute('aria-valuenow'));
    fireEvent.keyDown(resizeHandle, { key: 'ArrowLeft' });
    expect(Number(resizeHandle.getAttribute('aria-valuenow'))).toBe(previousWidth + 40);
    await user.click(within(details).getByRole('button', { name: 'Expand listing details' }));
    expect(details.classList.contains('expanded')).toBe(true);
    await user.click(within(details).getByRole('button', { name: 'Restore listing details panel' }));
    expect(details.classList.contains('expanded')).toBe(false);
  }, 25000);

  it('filters the portfolio calendar by property, owner, agent and reservation status', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    // The seeded stays sit a few days either side of today, so near a month boundary they can be on the previous page.
    await screen.findByLabelText('Filter calendar by property');
    if (!screen.queryAllByRole('button', { name: /Sarah Johnson.*Villa Lagos/ }).length) {
      await user.click(screen.getByRole('button', { name: /Previous month/i }));
    }
    expect((await screen.findAllByRole('button', { name: /Sarah Johnson.*Villa Lagos/ })).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Filter calendar by property'), { target: { value: 'L3' } });
    fireEvent.change(screen.getByLabelText('Filter calendar by reservation status'), { target: { value: 'pending' } });
    expect(screen.getByRole('button', { name: /Tom Becker.*Beach House/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sarah Johnson.*Villa Lagos/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter calendar by owner'), { target: { value: 'O3' } });
    fireEvent.change(screen.getByLabelText('Filter calendar by agent'), { target: { value: 'A2' } });
    expect(screen.getByText('No listings match these filters.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter calendar by agent'), { target: { value: 'A1' } });
    expect(screen.getByRole('button', { name: /Tom Becker.*Beach House/ })).toBeTruthy();
  });

  it('creates/removes maintenance blocks, blocks client availability and audits both changes', async () => {
    const { checkIn, checkOut } = getFutureStay();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const listingCard = screen.getByText('Villa Lagos').closest('.listing-card');
    await user.click(within(listingCard).getByRole('button', { name: 'Villa Lagos' }));
    const details = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(details).getByRole('button', { name: 'Block maintenance dates' }));
    const maintenanceForm = await screen.findByRole('dialog', { name: 'Block maintenance dates' });
    await openBookingMonth(user, monthName(checkIn));
    await selectDate(user, checkIn);
    await selectDate(user, checkOut);
    await user.type(within(maintenanceForm).getByLabelText('Reason (optional)'), 'Pool repairs');
    await user.click(within(maintenanceForm).getByRole('button', { name: 'Block selected dates' }));

    await waitFor(() => {
      const blocks = JSON.parse(window.localStorage.getItem('clariva.maintenance-blocks.v1'));
      expect(blocks.some((b) => (
        b.listing === 'L1'
        && b.in === toISODate(checkIn)
        && b.out === toISODate(checkOut)
        && b.reason === 'Pool repairs'
        && b.actorRole === 'owner'
        && b.actorId === 'O1'
      ))).toBe(true);
    });
    const audits = JSON.parse(window.localStorage.getItem('clariva.audit-history.v1'));
    expect(audits.some((a) => a.entityType === 'maintenance' && a.action === 'maintenance-block-created' && a.actorRole === 'owner')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(screen.getByRole('button', { name: 'Villa Lagos', exact: true }));
    const clientDetails = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(clientDetails).getByRole('button', { name: 'Book now' }));
    await openBookingMonth(user, monthName(checkIn));
    const dayName = checkIn.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName}, reserved`) }).disabled).toBe(true);
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: 'View listing Villa Lagos' }));
    const ownerDetails = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(ownerDetails).getByRole('button', { name: /Pool repairs/ }));
    const maintenanceDetail = await screen.findByRole('dialog', { name: 'Maintenance block' });
    await user.click(within(maintenanceDetail).getByRole('button', { name: 'Remove maintenance block' }));
    await waitFor(() => {
      const blocks = JSON.parse(window.localStorage.getItem('clariva.maintenance-blocks.v1') || '[]');
      expect(blocks.every((b) => !(b.listing === 'L1' && b.reason === 'Pool repairs'))).toBe(true);
    });
    const auditsAfter = JSON.parse(window.localStorage.getItem('clariva.audit-history.v1'));
    expect(auditsAfter.some((a) => a.action === 'maintenance-block-removed')).toBe(true);
  }, 25000);

  it('lets managing agents respond to guest reviews and records the reply in the audit history', async () => {
    const review = {
      id: 'review-RES-10482',
      reservationId: 'RES-10482',
      guest: 'G1',
      listing: 'L1',
      rating: 5,
      comment: 'Wonderful stay.',
      createdAt: new Date().toISOString(),
    };
    window.localStorage.setItem('clariva.reviews.v1', JSON.stringify([review]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const listingCard = screen.getByText('Villa Lagos').closest('.listing-card');
    await user.click(within(listingCard).getByRole('button', { name: 'Villa Lagos' }));
    const details = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.type(within(details).getByLabelText('Reply to review'), 'Thank you for staying with us!');
    await user.click(within(details).getByRole('button', { name: 'Save response' }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('clariva.review-responses.v1'))).toMatchObject([{
      reviewId: review.id,
      listingId: 'L1',
      actorRole: 'agent',
      actorId: 'A1',
      text: 'Thank you for staying with us!',
    }]));
    expect(JSON.parse(window.localStorage.getItem('clariva.audit-history.v1'))[0]).toMatchObject({
      entityType: 'review',
      entityId: review.id,
      action: 'review-response-created',
    });
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(screen.getByRole('button', { name: 'Villa Lagos', exact: true }));
    const clientDetails = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(within(clientDetails).getByText('Thank you for staying with us!')).toBeTruthy();
    expect(within(clientDetails).getByText('Host response')).toBeTruthy();
  }, 15000);

  it('notifies the assigned agent and owner, then shows the client the confirmation', async () => {
    const user = userEvent.setup();
    const app = render(<App />);
    const formDialog = await openBookingForm(user);
    const { checkIn, checkOut } = getFutureStay();
    await submitBookingRequest(user, formDialog, checkIn, checkOut);

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    expect(screen.getByText(/1 guest request pending/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const ownerRows = screen.getAllByRole('row', { name: /RES-\d+/ });
    const ownerRow = ownerRows.find((row) => /pending/i.test(row.textContent)) || ownerRows[ownerRows.length - 1];
    expect(within(ownerRow).queryByRole('button', { name: 'Confirm' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    expect(screen.getByText(/1 guest request needs your attention/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const agentRows = screen.getAllByRole('row', { name: /RES-\d+/ });
    const agentRow = agentRows.find((row) => within(row).queryByRole('button', { name: 'Accept' })) || agentRows[agentRows.length - 1];
    await user.click(within(agentRow).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(agentRow.textContent).toContain('Confirmed'));
    expect(within(agentRow).queryByRole('button', { name: 'Reject' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText('CONFIRMED STAY')).toBeTruthy();
    expect(screen.getByText(/Confirmed by your agent/)).toBeTruthy();
    expect(screen.queryByText(/booking request for Villa Lagos.*was accepted/i)).toBeNull();
    const savedNotifications = JSON.parse(window.localStorage.getItem('clariva.client-notifications.v1'));
    expect(savedNotifications).toMatchObject([{
      guest: 'G1',
      /* dynamic id */
      status: 'confirmed',
      read: false,
    }]);

    await user.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(screen.getByRole('heading', { name: /Notifications/ })).toBeTruthy();
    expect(screen.getByText(/was accepted/i)).toBeTruthy();
    await waitFor(() => {
      const updatedNotifications = JSON.parse(window.localStorage.getItem('clariva.client-notifications.v1'));
      expect(updatedNotifications[0].read).toBe(true);
    });

    app.unmount();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(screen.getByText(/was accepted/i)).toBeTruthy();
  }, 15000);

  it('rejects a date request and releases its dates for another booking', async () => {
    const user = userEvent.setup();
    render(<App />);
    const formDialog = await openBookingForm(user);
    const { checkIn, checkOut } = getFutureStay();
    await submitBookingRequest(user, formDialog, checkIn, checkOut);

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const requestRows = screen.getAllByRole('row', { name: /RES-\d+/ });
    const requestRow = requestRows.find((row) => within(row).queryByRole('button', { name: 'Reject' })) || requestRows[requestRows.length - 1];
    await user.click(within(requestRow).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(requestRow.textContent).toContain('Rejected'));

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText('REQUEST DECLINED')).toBeTruthy();
    expect(screen.queryByText(/booking request for Villa Lagos.*was rejected/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(screen.getByText(/booking request for Villa Lagos.*was rejected/i)).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('clariva.client-notifications.v1'))[0]).toMatchObject({
      guest: 'G1',
      /* dynamic id */
      status: 'rejected',
      read: true,
    });
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await user.click(screen.getByRole('button', { name: 'Villa Lagos', exact: true }));
    const listingDialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    await user.click(within(listingDialog).getByRole('button', { name: 'Book now' }));
    await openBookingMonth(user, monthName(checkIn));
    const checkInLabel = checkIn.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const releasedDate = screen.getByRole('button', { name: checkInLabel, exact: true });
    expect(releasedDate.disabled).toBe(false);
    expect(releasedDate.classList.contains('reserved')).toBe(false);
  }, 15000);

  it('lists multiple upcoming and past stays and lets a client request a date change', async () => {
    const firstIn = isoOffsetFromToday(15);
    const firstOut = isoOffsetFromToday(18);
    const nextIn = isoOffsetFromToday(25);
    const nextOut = isoOffsetFromToday(28);
    const pastIn = isoOffsetFromToday(-45);
    const pastOut = isoOffsetFromToday(-42);
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify([
      { id: 'RES-22001', guest: 'G1', listing: 'L1', in: firstIn, out: firstOut, channel: 'Direct', status: 'confirmed', paid: 660, paidStatus: 'Paid', request: '—', guestCount: 2, tasks: [] },
      { id: 'RES-22002', guest: 'G1', listing: 'L4', in: nextIn, out: nextOut, channel: 'Direct', status: 'confirmed', paid: 390, paidStatus: 'Paid', request: '—', guestCount: 1, tasks: [] },
      { id: 'RES-22003', guest: 'G1', listing: 'L3', in: pastIn, out: pastOut, channel: 'Airbnb', status: 'confirmed', paid: 540, paidStatus: 'Paid', request: '—', guestCount: 3, tasks: [] },
    ]));

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'My Stays' }));
    expect(screen.getByRole('heading', { name: 'Upcoming stays' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Past stays' })).toBeTruthy();
    expect(screen.getByText('RES-22001')).toBeTruthy();
    expect(screen.getByText('RES-22002')).toBeTruthy();
    expect(screen.getByText('RES-22003')).toBeTruthy();
    const pastStaySection = screen.getByRole('heading', { name: 'Past stays' }).closest('section');
    await user.click(within(pastStaySection).getByRole('button', { name: 'Hide' }));
    expect(screen.queryByText('RES-22003')).toBeNull();
    await user.click(within(pastStaySection).getByRole('button', { name: 'Show' }));
    expect(screen.getByText('RES-22003')).toBeTruthy();

    const firstStay = within(screen.getByText('RES-22001').closest('article'));
    await user.click(firstStay.getByRole('button', { name: 'Request date change' }));
    const requestedIn = isoOffsetFromToday(20);
    const requestedOut = isoOffsetFromToday(23);
    fireEvent.change(firstStay.getByLabelText('New check-in'), { target: { value: requestedIn } });
    fireEvent.change(firstStay.getByLabelText('New check-out'), { target: { value: requestedOut } });
    await user.click(firstStay.getByRole('button', { name: 'Send date change request' }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem('clariva.reservations.v1'));
      expect(saved.find((reservation) => reservation.id === 'RES-22001').clientAction).toMatchObject({
        type: 'date-change',
        status: 'pending',
        in: requestedIn,
        out: requestedOut,
      });
    });
    expect(screen.getByText('Date change request sent to your agent.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const agentRow = screen.getByRole('row', { name: /RES-22001/ });
    await user.click(within(agentRow).getByRole('button', { name: 'Approve date change' }));
    await waitFor(() => expect(agentRow.textContent).toContain(new Date(`${requestedIn}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })));
    expect(JSON.parse(window.localStorage.getItem('clariva.reservations.v1')).find((reservation) => reservation.id === 'RES-22001')).toMatchObject({
      in: requestedIn,
      out: requestedOut,
      status: 'confirmed',
      clientAction: { type: 'date-change', status: 'approved' },
    });
    expect(JSON.parse(window.localStorage.getItem('clariva.client-notifications.v1'))).toMatchObject([{
      guest: 'G1',
      reservationId: 'RES-22001',
      status: 'date-changed',
      read: false,
    }]);

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText(/Date change approved/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(screen.getByText(/date change request for Villa Lagos.*was changed/i)).toBeTruthy();
  }, 15000);

  it('lets an agent approve cancellation and notifies the client', async () => {
    const checkIn = isoOffsetFromToday(20);
    const checkOut = isoOffsetFromToday(23);
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify([{
      id: 'RES-22101',
      guest: 'G1',
      listing: 'L1',
      in: checkIn,
      out: checkOut,
      channel: 'Direct',
      status: 'confirmed',
      paid: 660,
      paidStatus: 'Paid',
      request: '—',
      guestCount: 2,
      tasks: [],
    }]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'My Stays' }));
    const stay = within(screen.getByText('RES-22101').closest('article'));
    await user.click(stay.getByRole('button', { name: 'Request cancellation' }));
    await user.click(stay.getByRole('button', { name: 'Send cancellation request' }));
    expect(JSON.parse(window.localStorage.getItem('clariva.reservations.v1'))[0].clientAction).toMatchObject({
      type: 'cancellation',
      status: 'pending',
    });

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const row = screen.getByRole('row', { name: /RES-22101/ });
    await user.click(within(row).getByRole('button', { name: 'Approve cancellation' }));
    await waitFor(() => expect(row.textContent).toContain('Cancelled'));
    expect(JSON.parse(window.localStorage.getItem('clariva.reservations.v1'))[0]).toMatchObject({
      status: 'cancelled',
      clientAction: { type: 'cancellation', status: 'approved' },
    });

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText(/Cancellation approved/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(screen.getByText(/cancellation request for Villa Lagos.*was cancelled/i)).toBeTruthy();
  }, 15000);

  it('blocks conflicting date changes and preserves the stay when an agent rejects a request', async () => {
    const firstIn = isoOffsetFromToday(15);
    const firstOut = isoOffsetFromToday(18);
    const conflictIn = isoOffsetFromToday(25);
    const conflictOut = isoOffsetFromToday(28);
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify([
      { id: 'RES-22201', guest: 'G1', listing: 'L1', in: firstIn, out: firstOut, channel: 'Direct', status: 'confirmed', paid: 660, paidStatus: 'Paid', request: '—', guestCount: 2, tasks: [] },
      { id: 'RES-22202', guest: 'G2', listing: 'L1', in: conflictIn, out: conflictOut, channel: 'Direct', status: 'confirmed', paid: 660, paidStatus: 'Paid', request: '—', guestCount: 2, tasks: [] },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: 'My Stays' }));
    const stay = within(screen.getByText('RES-22201').closest('article'));
    await user.click(stay.getByRole('button', { name: 'Request date change' }));
    fireEvent.change(stay.getByLabelText('New check-in'), { target: { value: conflictIn } });
    fireEvent.change(stay.getByLabelText('New check-out'), { target: { value: conflictOut } });
    await user.click(stay.getByRole('button', { name: 'Send date change request' }));
    expect(screen.getByText('Those dates are unavailable for this listing. Choose another range.')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('clariva.reservations.v1'))[0].clientAction).toBeUndefined();

    fireEvent.change(stay.getByLabelText('New check-in'), { target: { value: isoOffsetFromToday(20) } });
    fireEvent.change(stay.getByLabelText('New check-out'), { target: { value: isoOffsetFromToday(23) } });
    await user.click(stay.getByRole('button', { name: 'Send date change request' }));
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Reservations/ }));
    const row = screen.getByRole('row', { name: /RES-22201/ });
    await user.click(within(row).getByRole('button', { name: 'Reject request' }));
    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    expect(screen.getByText(/Date change request for .* was not approved/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(screen.getByText(/date change request for Villa Lagos.*was not approved/i)).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('clariva.reservations.v1'))[0]).toMatchObject({
      in: firstIn,
      out: firstOut,
      status: 'confirmed',
      clientAction: { type: 'date-change', status: 'rejected' },
    });
    expect(JSON.parse(window.localStorage.getItem('clariva.client-notifications.v1'))[0]).toMatchObject({
      guest: 'G1',
      status: 'date-change-rejected',
      read: true,
    });
  }, 15000);

  it('disables reserved nights on that listing in the booking date picker', async () => {
    const user = userEvent.setup();
    const { checkIn, checkOut } = getFutureStay();
    const checkInISO = toISODate(checkIn);
    const checkOutISO = toISODate(checkOut);
    window.localStorage.setItem('clariva.reservations.v1', JSON.stringify([{
      id: 'RES-10999',
      guest: 'G2',
      listing: 'L1',
      in: checkInISO,
      out: checkOutISO,
      channel: 'Direct',
      status: 'pending',
      paid: 0,
      paidStatus: 'Pending',
      request: '—',
      tasks: [],
    }]));
    render(<App />);
    const formDialog = await openBookingForm(user);
    await openBookingMonth(user, monthName(checkIn));
    const lastReservedNight = new Date(checkOut);
    lastReservedNight.setDate(lastReservedNight.getDate() - 1);
    const dayName = (date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName(checkIn)}, reserved`) }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName(lastReservedNight)}, reserved`) }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName(checkOut)}`) }).disabled).toBe(false);
    expect(formDialog).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Villa Lagos' })).getByRole('button', { name: 'Close details panel' }));
    await user.click(screen.getByRole('button', { name: 'Apartment 4', exact: true }));
    const otherListingDialog = await screen.findByRole('dialog', { name: 'Apartment 4' });
    await user.click(within(otherListingDialog).getByRole('button', { name: 'Book now' }));
    await openBookingMonth(user, monthName(checkIn));
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName(checkIn)}`) }).disabled).toBe(false);
  }, 15000);

  it('updates the booking picker when another tab reserves a stay', async () => {
    const user = userEvent.setup();
    const { checkIn, checkOut } = getFutureStay();
    render(<App />);
    await openBookingForm(user);
    await openBookingMonth(user, monthName(checkIn));

    const dayName = (date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const firstOfFebruary = screen.getByRole('button', { name: new RegExp(`^${dayName(checkIn)}$`) });
    expect(firstOfFebruary.disabled).toBe(false);
    const reservation = {
      id: 'RES-10998',
      guest: 'G2',
      listing: 'L1',
      in: toISODate(checkIn),
      out: toISODate(checkOut),
      channel: 'Direct',
      status: 'pending',
      paid: 0,
      paidStatus: 'Pending',
      request: '—',
      tasks: [],
    };
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'clariva.reservations.v1',
      newValue: JSON.stringify([reservation]),
    }));

    await waitFor(() => expect(firstOfFebruary.disabled).toBe(true));
    expect(screen.getByRole('button', { name: new RegExp(`^${dayName(checkIn)}, reserved`) })).toBe(firstOfFebruary);
  });

  it('sends agent replies and persists task completion', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /Inbox/ }));

    const reply = screen.getByRole('textbox', { name: 'Write a reply' });
    await user.click(screen.getByRole('button', { name: '✨ Suggest reply' }));
    expect(reply.value).toContain('Hi Sarah');
    await user.clear(reply);
    await user.type(reply, 'QA-free reply check');
    await user.click(screen.getByRole('button', { name: 'Send', exact: true }));
    expect(document.querySelector('.thread-messages').textContent).toContain('QA-free reply check');
    await waitFor(() => {
      const conversations = JSON.parse(window.localStorage.getItem('clariva.conversations.v1'));
      expect(conversations.find((thread) => thread.guest === 'G1').messages.at(-1).text).toBe('QA-free reply check');
    });

    await user.click(screen.getByRole('button', { name: /Tasks/ }));
    const tasks = screen.getAllByRole('button', { name: 'Mark incomplete' });
    const task = tasks[0];
    await user.click(task);
    await waitFor(() => {
      const reservations = JSON.parse(window.localStorage.getItem('clariva.reservations.v1'));
      expect(reservations[0].tasks[0].done).toBe(false);
    });
  });

  it('shares one local conversation between agent Inbox and client Messages', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /Inbox/ }));

    const agentReply = screen.getByRole('textbox', { name: 'Write a reply' });
    await user.type(agentReply, 'Agent to client');
    await user.click(screen.getByRole('button', { name: 'Send', exact: true }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.conversations.v1'))
        .find((thread) => thread.guest === 'G1').messages.at(-1).text).toBe('Agent to client');
    });

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: /Messages/ }));
    expect(document.querySelector('.thread-messages').textContent).toContain('Agent to client');

    const clientMessage = screen.getByRole('textbox', { name: 'Write a message' });
    await user.type(clientMessage, 'Client to agent');
    await user.click(screen.getByRole('button', { name: 'Send', exact: true }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.conversations.v1'))
        .find((thread) => thread.guest === 'G1').messages.at(-1).text).toBe('Client to agent');
    });

    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /Inbox/ }));
    expect(document.querySelector('.thread-messages').textContent).toContain('Client to agent');
  });

  it('opens host profiles from the client chat, owner hub, and on-site inbox', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: /Messages/ }));
    await user.click(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" }));
    expect(screen.getByRole('heading', { name: 'Sam Adeyemi' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sam’s places' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Villa Lagos/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: "View Sarah Johnson's profile" }));
    expect(screen.getByRole('heading', { name: 'Sarah Johnson' })).toBeTruthy();
    expect(screen.getByText('Your profile details are only shown to you. Your personal contact information is not displayed here.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(await screen.findByRole('button', { name: "View Adaeze Nwosu's profile" }));
    expect(screen.getByRole('heading', { name: 'Adaeze Nwosu' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Agent Hub' }));
    await user.click(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" }));
    expect(screen.getByRole('heading', { name: 'Sam Adeyemi' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'On-site', exact: true }));
    await user.click(screen.getByRole('button', { name: /Inbox/ }));
    await user.click((await screen.findAllByRole('button', { name: "View Sam Adeyemi's profile" }))[0]);
    expect(screen.getByRole('heading', { name: 'Sam Adeyemi' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: /^View Bisi Okonkwo's profile$/ }));
    expect(screen.getByRole('heading', { name: 'Bisi Okonkwo' })).toBeTruthy();
    expect(screen.getAllByText('On-site team').length).toBeGreaterThan(0);
  });

  it('shows saved profile photos in the top bar and every linked person avatar', async () => {
    const user = userEvent.setup();
    const samPhoto = 'data:image/png;base64,c2Ft';
    const adaPhoto = 'data:image/png;base64,YWRh';
    window.localStorage.setItem('clariva.profiles.v1', JSON.stringify({
      'agent:A1': { name: 'Sam Adeyemi', photoURL: samPhoto },
      'owner:O1': { name: 'Adaeze Nwosu', photoURL: adaPhoto },
    }));
    render(<App />);

    expect(screen.getByRole('button', { name: "View Sam Adeyemi's profile" }).querySelector('img').getAttribute('src'))
      .toBe(samPhoto);

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: /Messages/ }));
    expect((await screen.findByRole('button', { name: "View Sam Adeyemi's profile" })).querySelector('img').getAttribute('src'))
      .toBe(samPhoto);

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    expect(screen.getByRole('button', { name: "View Adaeze Nwosu's profile" }).querySelector('img').getAttribute('src'))
      .toBe(adaPhoto);
    await user.click(await screen.findByRole('button', { name: 'Agent Hub' }));
    expect((await screen.findByRole('button', { name: "View Sam Adeyemi's profile" })).querySelector('img').getAttribute('src'))
      .toBe(samPhoto);
    await user.click(screen.getByRole('button', { name: 'On-site chat' }));
    expect((await screen.findByRole('button', { name: "View Sam Adeyemi's profile" })).querySelector('img').getAttribute('src'))
      .toBe(samPhoto);

    await user.click(screen.getByRole('button', { name: 'On-site', exact: true }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Select field account' }), 'F2');
    await user.click(await screen.findByRole('button', { name: /Inbox/ }));
    const ownerMessageProfile = await screen.findByRole('button', { name: "View Adaeze Nwosu's profile" });
    expect(ownerMessageProfile.querySelector('img').getAttribute('src')).toBe(adaPhoto);
  });

  it('lets a host edit their profile and manage profile listings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: "View Sam Adeyemi's profile" }));
    await user.click(screen.getByRole('button', { name: 'Edit profile' }));
    const aboutField = screen.getByRole('textbox', { name: 'About' });
    await user.clear(aboutField);
    await user.type(aboutField, 'A host who loves welcoming guests.');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('A host who loves welcoming guests.')).toBeTruthy();
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.profiles.v1'))['agent:A1'].bio)
        .toBe('A host who loves welcoming guests.');
    });

    await user.click(screen.getByRole('button', { name: 'Add a listing' }));
    const listingDrawer = screen.getByRole('dialog', { name: 'Add listing' });
    expect(within(listingDrawer).getByRole('button', { name: '+ Add photos' })).toBeTruthy();
    await user.type(screen.getByLabelText('Building / apartment name'), 'Harbor View');
    await user.type(screen.getByLabelText('Property type'), 'Apartment');
    await user.clear(screen.getByLabelText('Nightly rate'));
    await user.type(screen.getByLabelText('Nightly rate'), '150');
    await user.click(screen.getByRole('button', { name: 'Add listing', exact: true }));
    const harborCard = await screen.findByRole('button', { name: /Harbor View/ });
    expect(harborCard).toBeTruthy();
    const harborCardWrap = harborCard.closest('.profile-listing-wrap');
    await user.hover(harborCardWrap);
    await user.click(within(harborCardWrap).getByRole('button', { name: 'Remove from profile' }));
    expect(document.querySelector('.profile-listing-grid').textContent).not.toContain('Harbor View');
    expect(JSON.parse(window.localStorage.getItem('clariva.listings.v1')).some((listing) => listing.name === 'Harbor View'))
      .toBe(true);
  });

  it('lets owners and clients edit their own profile details', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: "View Adaeze Nwosu's profile" }));
    await user.click(screen.getByRole('button', { name: 'Edit profile' }));
    await user.clear(screen.getByRole('textbox', { name: 'About' }));
    await user.type(screen.getByRole('textbox', { name: 'About' }), 'I manage welcoming homes in Lagos.');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('I manage welcoming homes in Lagos.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add a listing' }));
    const ownerListingDrawer = screen.getByRole('dialog', { name: 'Add listing' });
    expect(within(ownerListingDrawer).getByLabelText('Building / apartment name')).toBeTruthy();
    expect(within(ownerListingDrawer).queryByLabelText('Owner')).toBeNull();
    await user.click(within(ownerListingDrawer).getByRole('button', { name: 'Close details panel' }));

    await user.click(screen.getByRole('button', { name: 'Client', exact: true }));
    await user.click(screen.getByRole('button', { name: "View Sarah Johnson's profile" }));
    await user.click(screen.getByRole('button', { name: 'Edit profile' }));
    await user.clear(screen.getByRole('textbox', { name: 'About' }));
    await user.type(screen.getByRole('textbox', { name: 'About' }), 'I love exploring new places.');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('I love exploring new places.')).toBeTruthy();
    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem('clariva.profiles.v1'));
      expect(saved['owner:O1'].bio).toBe('I manage welcoming homes in Lagos.');
      expect(saved['client:G1'].bio).toBe('I love exploring new places.');
    });
  });

  it('updates the open profile when the viewing-as account changes', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: "View Sam Adeyemi's profile" }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Select agent account' }), 'A2');
    expect(await screen.findByRole('heading', { name: 'Tolu Bankole' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Apartment 4/ })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: "View Adaeze Nwosu's profile" }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Select owner account' }), 'O2');
    expect(await screen.findByRole('heading', { name: 'Chuka Eze' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Apartment 4/ })).toBeTruthy();
  });

  it('sends an owner notice to the selected agent and exposes it in the agent portal', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Agent Hub' }));
    expect(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" })).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Message', exact: true })[0]);
    expect((await screen.findByRole('combobox', { name: 'Send notice to' })).value).toBe('A1');
    const fieldMessagesBefore = JSON.parse(window.localStorage.getItem('clariva.field-messages.v1'));

    const target = screen.getByRole('combobox', { name: 'Send notice to' });
    await user.type(screen.getByRole('textbox', { name: 'Notice message' }), 'Maintenance update');
    await user.click(screen.getByRole('button', { name: /Send/ }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.notices.v1')).at(-1)).toMatchObject({
        ownerId: 'O1',
        agentId: 'A1',
        text: 'Maintenance update',
      });
    });
    expect(JSON.parse(window.localStorage.getItem('clariva.field-messages.v1'))).toEqual(fieldMessagesBefore);
    expect(screen.getByText(/does not change a booking or calendar, or create a task/i)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /^Notices/ }));
    expect(await screen.findByText('Maintenance update')).toBeTruthy();
  });

  it('keeps agent tasks, owner directory, and on-site replies focused on separate work', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));

    await user.click(screen.getByRole('button', { name: /^Tasks/ }));
    expect(await screen.findByRole('heading', { name: 'Tasks' })).toBeTruthy();
    expect(screen.queryByText('Message the on-site team')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Owner Hub' }));
    expect(await screen.findByRole('heading', { name: 'Owner Hub' })).toBeTruthy();
    expect(screen.queryByText('Message on-site team')).toBeNull();
    expect(screen.queryByRole('button', { name: 'View notices' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /^On-site replies/ }));
    expect(await screen.findByRole('heading', { name: 'On-site replies' })).toBeTruthy();
    expect(screen.queryByText('Jobs completed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign jobs' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Message to on-site team' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Message on-site team' }));
    expect(screen.getByRole('button', { name: 'Hide message form' }).getAttribute('aria-expanded')).toBe('true');
    await user.type(screen.getByRole('textbox', { name: 'Message to on-site team' }), 'Please check the front door lock.');
    await user.click(screen.getByRole('button', { name: 'Send to on-site team' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.field-messages.v1'))[0]).toMatchObject({
        fromRole: 'agent',
        fromId: 'A1',
        text: 'Please check the front door lock.',
      });
    });
  });

  it('marks only the active agent’s on-site replies as read when opening the page', async () => {
    window.localStorage.setItem('clariva.field-messages.v1', JSON.stringify([
      {
        id: 'agent-a1-message',
        fromRole: 'agent',
        fromId: 'A1',
        toStaffId: 'F1',
        text: 'Check the entry lock.',
        at: new Date().toISOString(),
        replies: [{ id: 'reply-a1', text: 'Checked.', at: new Date().toISOString() }],
      },
      {
        id: 'agent-a2-message',
        fromRole: 'agent',
        fromId: 'A2',
        toStaffId: 'F1',
        text: 'Check the lights.',
        at: new Date().toISOString(),
        replies: [{ id: 'reply-a2', text: 'Done.', at: new Date().toISOString() }],
      },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Agent', exact: true }));
    await user.click(screen.getByRole('button', { name: /^On-site replies/ }));

    await waitFor(() => {
      const messages = JSON.parse(window.localStorage.getItem('clariva.field-messages.v1'));
      expect(messages.find((message) => message.id === 'agent-a1-message').replies[0].readByAgent).toBe(true);
      expect(messages.find((message) => message.id === 'agent-a2-message').replies[0].readByAgent).toBeUndefined();
    });
  });

  it('creates, assigns, edits, completes, and notifies shared owner tasks', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));

    expect(await screen.findByRole('button', { name: /open task/i })).toBeTruthy();
    expect(screen.queryByLabelText('Task title')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Tasks' }));

    expect(await screen.findByText(/Demo tasks are stored in this browser/i)).toBeTruthy();
    await user.type(screen.getByLabelText('Task title'), 'Check the water pump');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Task property' }), 'L1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Assign to on-site staff' }), 'F1');
    await user.click(screen.getByRole('button', { name: '+ Add task' }));

    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.owner-tasks.v1'))[0]).toMatchObject({
        title: 'Check the water pump',
        listingId: 'L1',
        assigneeId: 'F1',
        assigneeName: 'Bisi Okonkwo',
        status: 'open',
      });
    });
    expect(screen.getByText('Bisi Okonkwo · Lead Cleaner')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('clariva.field-messages.v1'))).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ text: 'Check the water pump' })]),
    );

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Task title'));
    await user.type(screen.getByLabelText('Task title'), 'Inspect the water pump');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Inspect the water pump')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'On-site', exact: true }));
    expect(await screen.findByText('Owner-assigned tasks')).toBeTruthy();
    expect(screen.getByText('Inspect the water pump')).toBeTruthy();
    expect(screen.getByText('New task assigned')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mark complete' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.owner-tasks.v1'))[0]).toMatchObject({
        title: 'Inspect the water pump',
        status: 'done',
        done: true,
      });
    });

    await user.click(screen.getByRole('button', { name: 'Mark notification read' }));
    expect(screen.queryByText('New task assigned')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Tasks' }));
    expect(await screen.findByText(/Inspect the water pump/)).toBeTruthy();
    expect(screen.getByText('Villa Lagos · Bisi Okonkwo · done')).toBeTruthy();
  });

  it('keeps owner/on-site chat property-linked and shares replies across demo roles', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'On-site chat' }));

    expect(await screen.findByText(/direct, property-linked conversation/i)).toBeTruthy();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Chat property' }), 'L1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'On-site contact' }), 'F1');
    await user.type(screen.getByRole('textbox', { name: 'On-site message' }), 'Please check the water pump.');
    await user.click(screen.getByRole('button', { name: 'Send', exact: true }));

    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.owner-onsite-threads.v1'))).toContainEqual(
        expect.objectContaining({
          ownerId: 'O1',
          listingId: 'L1',
          fieldId: 'F1',
          messages: [expect.objectContaining({ senderRole: 'owner', text: 'Please check the water pump.' })],
        }),
      );
    });
    expect(JSON.parse(window.localStorage.getItem('clariva.owner-tasks.v1'))).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'On-site', exact: true }));
    await user.click(screen.getByRole('button', { name: /Inbox/ }));
    const ownerReply = screen.getByRole('textbox', { name: 'Reply to Adaeze Nwosu about Villa Lagos' });
    await user.type(ownerReply, 'I will inspect it now.');
    await user.click(within(ownerReply.closest('.field-msg-reply-row')).getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      const thread = JSON.parse(window.localStorage.getItem('clariva.owner-onsite-threads.v1'))[0];
      expect(thread.messages.at(-1)).toMatchObject({ senderRole: 'field', text: 'I will inspect it now.' });
    });

    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'On-site chat' }));
    expect((await screen.findAllByText(/I will inspect it now/)).length).toBeGreaterThan(0);
  });

  it('keeps job updates focused on the completed-work history', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Job updates' }));

    expect(await screen.findByText(/record of work on-site staff have marked complete/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enable desktop alerts' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open last WhatsApp alert' })).toBeNull();
  });

  it('validates and persists listing edits', async () => {
    const user = userEvent.setup();
    const app = render(<App />);
    await user.click(screen.getByRole('button', { name: '+ Add listing' }));
    await user.type(screen.getByLabelText('Building / apartment name'), 'Courtyard Studio');
    await user.type(screen.getByLabelText('Property type'), 'Studio');
    // New listings start in naira at ₦50,000.
    expect(screen.getByLabelText('Currency').value).toBe('NGN');
    expect(screen.getByLabelText('Nightly rate').value).toBe('50000');
    fireEvent.change(screen.getByLabelText('Nightly rate'), { target: { value: '0' } });
    await user.click(screen.getByRole('button', { name: 'Add listing', exact: true }));
    expect(screen.getByRole('status').textContent).toContain('Enter a nightly rate between ₦1 and ₦50,000,000');
    expect(window.localStorage.getItem('clariva.listings.v1')).toBeNull();

    fireEvent.change(screen.getByLabelText('Nightly rate'), { target: { value: '150' } });
    await user.click(screen.getByRole('button', { name: 'Add listing', exact: true }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('clariva.listings.v1')).at(-1)).toMatchObject({
        name: 'Courtyard Studio',
        type: 'Studio',
        rate: 150,
        currency: 'NGN',
      });
    });

    app.unmount();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    expect(await screen.findByRole('button', { name: 'Courtyard Studio' })).toBeTruthy();
  });

  it('supports keyboard search and gives the drawer modal semantics', async () => {
    const user = userEvent.setup();
    render(<App />);
    const search = screen.getByRole('combobox', { name: 'Search reservations, guests, listings…' });
    await user.type(search, 'Villa');
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function getClientRects() {
      return window.getComputedStyle(this).display === 'none' ? [] : [{}];
    });
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Tab}');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Villa Lagos' })).toBeNull());
    expect(document.activeElement).toBe(search);
  });

  it('lets an owner activate Subagent mode, see full agent tools, and return to the Owner portal', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Enter Owner portal
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    expect(screen.getByText(/Good morning/i)).toBeTruthy();

    // Open Subagent activation modal
    await user.click(screen.getByRole('button', { name: 'Operate as Subagent' }));
    const modal = await screen.findByRole('dialog', { name: /Operate as Subagent/i });
    expect(modal).toBeTruthy();
    expect(within(modal).getByText(/Use my current details/i)).toBeTruthy();
    expect(within(modal).getByText(/Create new Subagent details/i)).toBeTruthy();

    // Activate with existing/current details
    await user.click(within(modal).getByRole('button', { name: /Activate Subagent|Switch to Subagent/i }));

    // Should now be in agent mode labeled Sub-agent
    await waitFor(() => {
      expect(screen.getByText('Sub-agent')).toBeTruthy();
    });
    expect(screen.getByText(/Operating as Sub-agent/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Return to Owner portal' })).toBeTruthy();

    // Subagent profile persisted
    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem('clariva.subagents.v1') || '[]');
      expect(saved.length).toBeGreaterThanOrEqual(1);
      expect(saved[0]).toMatchObject({
        isSubagent: true,
        linkedOwnerId: 'O1',
      });
      expect(saved[0].name).toBeTruthy();
    });

    // Full agent nav is available
    expect(screen.getByRole('button', { name: /Dashboard/i }) || screen.getByText(/Dashboard/i)).toBeTruthy();

    // Return to Owner portal
    await user.click(screen.getByRole('button', { name: 'Return to Owner portal' }));
    await waitFor(() => {
      expect(screen.getByText(/Good morning/i)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Return to Owner portal' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Operate as Subagent' })).toBeTruthy();
  }, 15000);

  it('keeps the same sub-agent ID and supports repeated Owner <-> Sub-agent round-trips with updated details', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Owner -> Sub-agent (first time)
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Operate as Subagent' }));
    let modal = await screen.findByRole('dialog', { name: /Operate as Subagent/i });
    await user.click(within(modal).getByRole('button', { name: /Activate Subagent|Switch to Subagent/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Return to Owner portal' })).toBeTruthy());
    const firstId = JSON.parse(window.localStorage.getItem('clariva.subagents.v1') || '[]')[0]?.id;
    expect(firstId).toBeTruthy();

    // Sub-agent -> Owner
    await user.click(screen.getByRole('button', { name: 'Return to Owner portal' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Operate as Subagent' })).toBeTruthy());

    // Owner -> Sub-agent (choose Create new Subagent details; should update display name in place without orphaning ID)
    await user.click(screen.getByRole('button', { name: 'Operate as Subagent' }));
    modal = await screen.findByRole('dialog', { name: /Operate as Subagent/i });
    await user.click(within(modal).getByRole('radio', { name: /Create new Subagent details/i }));
    const nameInput = within(modal).getByPlaceholderText(/Adaeze|Subagent name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Adaeze Co-host');
    await user.click(within(modal).getByRole('button', { name: /Activate Subagent|Switch to Subagent/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Return to Owner portal' })).toBeTruthy();
      expect(screen.getByText(/Good morning, Adaeze/i)).toBeTruthy();
    });
    const updated = JSON.parse(window.localStorage.getItem('clariva.subagents.v1') || '[]');
    expect(updated.length).toBe(1);
    expect(updated[0].id).toBe(firstId);
    expect(updated[0].name).toBe('Adaeze Co-host');

    // Sub-agent -> Owner -> reopen modal shows updated name -> switch back again
    await user.click(screen.getByRole('button', { name: 'Return to Owner portal' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Operate as Subagent' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Operate as Subagent' }));
    modal = await screen.findByRole('dialog', { name: /Operate as Subagent/i });
    expect(within(modal).getByText(/Continue as “Adaeze Co-host”/i)).toBeTruthy();
    await user.click(within(modal).getByRole('button', { name: 'Switch to Subagent' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Return to Owner portal' })).toBeTruthy());
  }, 15000);
});

