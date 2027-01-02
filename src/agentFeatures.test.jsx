import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';
import { LISTINGS } from './data';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');
afterEach(() => window.history.replaceState({}, '', '/'));

const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));

describe('Catalogue link', () => {
  it('copies a link an agent can share, and it opens a public catalogue without private details', async () => {
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((item) => (
      item.id === 'L1' ? { ...item, guestGuide: { ...item.guestGuide, wifiPassword: 'TOP-SECRET-WIFI', instructions: 'Gate code 9999' } } : item
    ))));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: 'Copy catalogue link' }));
    const link = (await screen.findByRole('textbox', { name: 'Shared catalogue link' })).value;
    expect(link).toContain('?catalogue=');
    const token = new URL(link).searchParams.get('catalogue');
    expect(store('clariva.catalogue-shares.v1')).toMatchObject([{ token, creatorRole: 'agent', profileId: 'A1' }]);

    // Clicking again reuses the same link.
    await user.click(screen.getByRole('button', { name: 'Copy link again' }));
    expect(store('clariva.catalogue-shares.v1')).toHaveLength(1);

    // A visitor opens it.
    cleanup();
    window.history.pushState({}, '', `/?catalogue=${token}`);
    render(<App />);
    expect(await screen.findByText('Shared property catalogue')).toBeTruthy();
    const sharerCard = screen.getByRole('region', { name: 'Shared by Sam Adeyemi' });
    expect(within(sharerCard).getByText('Property Agent')).toBeTruthy();
    expect(within(sharerCard).getByText(/published stays?/i)).toBeTruthy();
    expect(await screen.findByText('Villa Lagos')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/TOP-SECRET-WIFI|Gate code 9999/);

    // Visitor can open a listing detail modal by clicking View.
    const villaCard = screen.getByText('Villa Lagos').closest('.listing-card');
    await user.click(within(villaCard).getByRole('button', { name: 'View' }));
    const detailModal = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(within(detailModal).getByText(/Features & perks/i)).toBeTruthy();
    expect(within(detailModal).getByRole('button', { name: /Sign up to book/i })).toBeTruthy();
    expect(detailModal.textContent).not.toMatch(/TOP-SECRET-WIFI|Gate code 9999/);
    await user.click(within(detailModal).getByRole('button', { name: 'Close listing details' }));

    // Visitor can jump straight to Clariva sign up / sign in.
    const header = screen.getByRole('banner');
    expect(screen.queryByRole('button', { name: /Back to Clariva/i })).toBeNull();
    expect(within(header).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    await user.click(within(header).getByRole('button', { name: 'Sign up' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(await screen.findByText('Create your account')).toBeTruthy();
  });

  it('lets an owner share too, showing only that owner’s stays', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await user.click(await screen.findByRole('button', { name: 'Copy catalogue link' }));
    const token = new URL((await screen.findByRole('textbox', { name: 'Shared catalogue link' })).value).searchParams.get('catalogue');
    expect(store('clariva.catalogue-shares.v1')).toMatchObject([{ creatorRole: 'owner', profileId: 'O1' }]);
    cleanup();
    window.history.pushState({}, '', `/?catalogue=${token}`);
    render(<App />);
    const ownerCard = await screen.findByRole('region', { name: 'Shared by Adaeze Nwosu' });
    expect(within(ownerCard).getByText('Property Owner')).toBeTruthy();
    expect(await screen.findByText('Villa Lagos')).toBeTruthy();
    expect(screen.queryByText('Apartment 4')).toBeNull();
  });

  it('says plainly when a link is not available on this device', async () => {
    window.history.pushState({}, '', '/?catalogue=not-a-real-token-123');
    render(<App />);
    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toMatch(/.+/);
  });
});

describe('Listing booking settings survive editing', () => {
  it('keeps cleaning fee, minimum stay, cancellation policy and instant book when an owner edits a listing', async () => {
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((item) => (
      item.id === 'L1' ? { ...item, cleaningFee: 40, minNights: 2, cancellationPolicy: 'strict', instantBook: true } : item
    ))));
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const card = (await screen.findByText('Villa Lagos', { selector: '.listing-body button' })).closest('.listing-card');
    await user.click(within(card).getByRole('button', { name: /Edit listing/ }));
    const dialog = await screen.findByRole('dialog', { name: /Edit Villa Lagos/ });
    expect(within(dialog).getByLabelText(/Cleaning fee/).value).toBe('40');
    expect(within(dialog).getByLabelText(/Standard minimum stay/).value).toBe('2');
    expect(within(dialog).getByLabelText('Cancellation policy').value).toBe('strict');
    expect(within(dialog).getByLabelText(/Instant book/).checked).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(store('clariva.listings.v1').find((l) => l.id === 'L1')).toMatchObject({
      cleaningFee: 40, minNights: 2, cancellationPolicy: 'strict', instantBook: true,
    }));
  });
});

describe('Permanent listing deletion', () => {
  it('asks for confirmation, cancels safely, then permanently removes the listing across roles and notifies the agent', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    const card = (await screen.findByText('Villa Lagos', { selector: '.listing-body button' })).closest('.listing-card');
    await user.click(within(card).getByRole('button', { name: /Edit listing/ }));
    const dialog = await screen.findByRole('dialog', { name: /Edit Villa Lagos/ });
    await user.click(within(dialog).getByRole('button', { name: 'Delete listing' }));

    const confirm = await screen.findByRole('alertdialog');
    expect(confirm.textContent).toMatch(/permanent and irreversible/i);
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store('clariva.listings.v1') || LISTINGS).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'L1' })]),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Delete listing' }));
    const confirmAgain = await screen.findByRole('alertdialog');
    await user.click(within(confirmAgain).getByRole('button', { name: 'Delete permanently' }));

    await waitFor(() => {
      const saved = store('clariva.listings.v1');
      expect(saved.some((item) => item.id === 'L1')).toBe(false);
    });
    const notices = store('clariva.notices.v1') || [];
    expect(notices.some((n) => n.listingId === 'L1' && /permanently deleted/i.test(n.text))).toBe(true);

    // Removed from agent catalogue and client Explore Stays as well.
    await role(user, 'Agent');
    await user.click(screen.getByRole('button', { name: 'Listings' }));
    await waitFor(() => expect(screen.queryByText('Villa Lagos', { selector: '.listing-body button' })).toBeNull());

    await role(user, 'Client');
    await user.click(screen.getByRole('button', { name: 'Explore Stays' }));
    await waitFor(() => expect(screen.queryByText('Villa Lagos', { selector: '.listing-body button' })).toBeNull());
  });
});

describe('Agent settings', () => {
  it('saves the public profile and shows it on the agent’s profile page', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const form = await screen.findByRole('form', { name: 'Public profile' });
    await user.type(within(form).getByLabelText('Headline'), 'Short-let specialist in Lekki');
    await user.type(within(form).getByLabelText('Areas you cover'), 'Lekki, Ikoyi');
    await user.type(within(form).getByLabelText('Languages'), 'English, Yoruba');
    await user.type(within(form).getByLabelText('Years of experience'), '7');
    await user.click(within(form).getByRole('button', { name: 'Save profile' }));
    expect((await within(form).findByRole('status')).textContent).toBe('Profile saved.');
    expect(store('clariva.profiles.v1')['agent:A1']).toMatchObject({
      headline: 'Short-let specialist in Lekki', serviceAreas: 'Lekki, Ikoyi', languages: 'English, Yoruba', yearsExperience: 7,
    });
    await user.click(within(form).getByRole('button', { name: 'View my public profile' }));
    expect(await screen.findByText('Short-let specialist in Lekki')).toBeTruthy();
    expect(screen.getByText('Lekki, Ikoyi')).toBeTruthy();
    expect(screen.getByText('7 yrs')).toBeTruthy();
  });

  it('rejects bad values, and applies saved defaults to a new listing', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const form = await screen.findByRole('form', { name: 'New listing defaults' });
    fireEvent.change(within(form).getByLabelText('Minimum stay (nights)'), { target: { value: '0' } });
    await user.click(within(form).getByRole('button', { name: 'Save defaults' }));
    expect((await within(form).findByRole('alert')).textContent).toMatch(/Minimum stay/);
    expect(store('clariva.agent-settings.v1') || {}).toEqual({});

    expect(within(form).getByLabelText('Default currency').value).toBe('NGN');
    fireEvent.change(within(form).getByLabelText('Default currency'), { target: { value: 'USD' } });
    fireEvent.change(within(form).getByLabelText('Nightly price'), { target: { value: '180' } });
    fireEvent.change(within(form).getByLabelText('Cleaning fee'), { target: { value: '30' } });
    fireEvent.change(within(form).getByLabelText('Minimum stay (nights)'), { target: { value: '2' } });
    fireEvent.change(within(form).getByLabelText('Cancellation policy'), { target: { value: 'moderate' } });
    await user.click(within(form).getByRole('checkbox', { name: /Instant book/ }));
    await user.click(within(form).getByRole('button', { name: 'Save defaults' }));
    await waitFor(() => expect(store('clariva.agent-settings.v1')).toEqual({
      A1: { listingDefaults: { rate: 180, currency: 'USD', cleaningFee: 30, minNights: 2, cancellationPolicy: 'moderate', instantBook: true } },
    }));

    await user.click(screen.getByRole('button', { name: 'View my public profile' }));
    await user.click(await screen.findByRole('button', { name: 'Add a listing' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add listing' });
    expect(within(dialog).getByLabelText('Currency').value).toBe('USD');
    expect(within(dialog).getByLabelText(/Nightly rate/).value).toBe('180');
    expect(within(dialog).getByLabelText(/Cleaning fee/).value).toBe('30');
    expect(within(dialog).getByLabelText(/Standard minimum stay/).value).toBe('2');
    expect(within(dialog).getByLabelText('Cancellation policy').value).toBe('moderate');
    expect(within(dialog).getByLabelText(/Instant book/).checked).toBe(true);
  });
});

describe('Agent reviews', () => {
  const openSamProfile = async (user) => {
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Agent directory' }));
    await user.click(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" }));
  };

  it('lets a connected owner review their agent, edit it, and shows the rating in the directory', async () => {
    const user = userEvent.setup();
    render(<App />);
    await openSamProfile(user);
    const section = await screen.findByRole('region', { name: 'Reviews of Sam Adeyemi' });
    await user.click(within(section).getByRole('button', { name: 'Post review' }));
    expect((await within(section).findByRole('alert')).textContent).toMatch(/1 to 5/);
    await user.click(within(section).getByRole('radio', { name: '4 stars' }));
    await user.type(within(section).getByLabelText(/Your experience/), 'Always quick to reply.');
    await user.click(within(section).getByRole('button', { name: 'Post review' }));
    await waitFor(() => expect(store('clariva.agent-reviews.v1')).toMatchObject([{ agentId: 'A1', ownerId: 'O1', rating: 4, text: 'Always quick to reply.' }]));
    expect(await within(section).findByText('Always quick to reply.')).toBeTruthy();

    await user.click(within(section).getByRole('button', { name: 'Edit my review' }));
    await user.click(within(section).getByRole('radio', { name: '5 stars' }));
    await user.click(within(section).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(store('clariva.agent-reviews.v1')).toHaveLength(1));
    expect(store('clariva.agent-reviews.v1')[0]).toMatchObject({ rating: 5 });

    await user.click(screen.getByRole('button', { name: /Back/ }));
    expect(await screen.findByText('★ 5')).toBeTruthy();
  });

  it('lets the agent reply once, and does not let an unconnected owner review', async () => {
    window.localStorage.setItem('clariva.agent-reviews.v1', JSON.stringify([
      { id: 'AR-1', agentId: 'A1', ownerId: 'O1', rating: 5, text: 'Superb', createdAt: '2026-11-20T10:00:00.000Z' },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'View my public profile' }));
    const section = await screen.findByRole('region', { name: 'Reviews of Sam Adeyemi' });
    expect(within(section).getByText('Superb')).toBeTruthy();
    await user.type(within(section).getByLabelText('Reply to Adaeze Nwosu'), 'Thank you!');
    await user.click(within(section).getByRole('button', { name: 'Post reply' }));
    await waitFor(() => expect(store('clariva.agent-reviews.v1')[0].reply).toMatchObject({ text: 'Thank you!' }));
    expect(within(section).queryByRole('button', { name: 'Post reply' })).toBeNull();
    expect(within(section).getByText('Thank you!')).toBeTruthy();

    // An owner with no link to Sam sees the reviews but no form.
    cleanup();
    window.localStorage.setItem('clariva.listings.v1', JSON.stringify(LISTINGS.map((item) => (item.agentId === 'A1' && item.ownerId === 'O1' ? { ...item, agentId: 'A2' } : item))));
    render(<App />);
    await role(user, 'Owner');
    await user.click(screen.getByRole('button', { name: 'Agent directory' }));
    await user.click(await screen.findByRole('button', { name: "View Sam Adeyemi's profile" }));
    const again = await screen.findByRole('region', { name: 'Reviews of Sam Adeyemi' });
    expect(within(again).queryByRole('button', { name: 'Post review' })).toBeNull();
  });
});
