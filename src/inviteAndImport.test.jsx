import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';

const store = (key) => JSON.parse(window.localStorage.getItem(key) || 'null');
const compact = (date) => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const inDays = (count) => { const d = new Date(); d.setDate(d.getDate() + count); return d; };

afterEach(() => window.history.replaceState({}, '', '/'));

describe('iCal import', () => {
  it('previews an Airbnb-style file, imports it as blocked dates, and is safe to import twice', async () => {
    const a = inDays(70); const b = inDays(74); const c = inDays(90); const d = inDays(92);
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'BEGIN:VEVENT', 'UID:abc1@airbnb.com', `DTSTART;VALUE=DATE:${compact(a)}`, `DTEND;VALUE=DATE:${compact(b)}`, 'SUMMARY:Reserved', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:abc2@airbnb.com', `DTSTART;VALUE=DATE:${compact(c)}`, `DTEND;VALUE=DATE:${compact(d)}`, 'SUMMARY:Airbnb (Not available)', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:abc3@airbnb.com', `DTSTART;VALUE=DATE:${compact(c)}`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Cleaning', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    await user.selectOptions(await screen.findByLabelText('Filter calendar by property'), 'Villa Lagos');
    const panel = await screen.findByRole('region', { name: 'Import calendar for Villa Lagos' });
    await user.upload(within(panel).getByLabelText('Calendar file (.ics)'), new File([ics], 'airbnb.ics', { type: 'text/calendar' }));
    const preview = await within(panel).findByLabelText('Import preview');
    expect(preview.textContent).toMatch(/2 new/);
    expect(preview.textContent).toMatch(/1 repeating/);
    await user.click(within(preview).getByRole('button', { name: 'Import 2 blocked stays' }));
    await waitFor(() => expect(store('clariva.day-rules.v1')).toMatchObject([
      { listing: 'L1', kind: 'block', source: 'ics', uid: 'abc1@airbnb.com', in: iso(a), out: iso(b) },
      { listing: 'L1', kind: 'block', source: 'ics', uid: 'abc2@airbnb.com', in: iso(c), out: iso(d) },
    ]));
    // Sam (managing agent) is told.
    expect(store('clariva.notices.v1').at(-1).changes[0].summary).toMatch(/Imported 2 blocked stays from airbnb.ics/);

    // Importing the same file again changes nothing.
    await user.upload(within(panel).getByLabelText('Calendar file (.ics)'), new File([ics], 'airbnb.ics', { type: 'text/calendar' }));
    const second = await within(panel).findByLabelText('Import preview');
    expect(second.textContent).toMatch(/2 already imported/);
    expect(within(second).getByRole('button', { name: 'Nothing new to import' }).disabled).toBe(true);
    expect(store('clariva.day-rules.v1')).toHaveLength(2);
  });

  it('rejects files that are not calendars', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    await user.selectOptions(await screen.findByLabelText('Filter calendar by property'), 'Villa Lagos');
    const panel = await screen.findByRole('region', { name: 'Import calendar for Villa Lagos' });
    await user.upload(within(panel).getByLabelText('Calendar file (.ics)'), new File(['just text'], 'notes.ics', { type: 'text/calendar' }));
    expect((await within(panel).findByRole('alert')).textContent).toMatch(/does not look like an iCalendar/);
    expect(store('clariva.day-rules.v1') || []).toEqual([]);
  });
});

describe('Invite system', () => {
  const makeInvite = async (user, label, role) => {
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Field team' }));
    await user.type(await screen.findByLabelText(/Who is this for/), label);
    const roleInput = screen.getByLabelText('Their role');
    await user.clear(roleInput);
    await user.type(roleInput, role);
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    const link = (await screen.findByLabelText('Invite link')).value;
    expect(link).toContain('?invite=');
    return new URL(link).searchParams.get('invite');
  };
  const openLink = (token) => {
    cleanup();
    window.history.pushState({}, '', `/?invite=${token}`);
    render(<App />);
  };

  it('lets an owner invite a new field worker who joins by link and sees only that owner’s homes', async () => {
    const user = userEvent.setup();
    render(<App />);
    const token = await makeInvite(user, 'Chinedu', 'Plumber');
    expect(store('clariva.invites.v1')).toMatchObject([{ inviterRole: 'owner', inviterId: 'O1', label: 'Chinedu', roleTitle: 'Plumber', status: 'pending', token }]);

    openLink(token);
    expect(await screen.findByRole('heading', { name: /Join Adaeze Nwosu’s field team/ })).toBeTruthy();
    await user.type(screen.getByLabelText('Your name'), 'Chinedu Obi');
    await user.type(screen.getByLabelText(/Phone number/), '+234 803 111 2222');
    await user.click(screen.getByRole('button', { name: 'Join team' }));

    await waitFor(() => expect(store('clariva.field-links.v1')).toMatchObject([{ principalRole: 'owner', principalId: 'O1' }]));
    expect(store('clariva.field-staff.v1')).toMatchObject([{ name: 'Chinedu Obi', role: 'Plumber', phone: '+234 803 111 2222' }]);
    expect(store('clariva.invites.v1')[0]).toMatchObject({ status: 'accepted' });
    expect(window.location.search).toBe('');

    // He lands in the field app, linked to Adaeze's homes only.
    await user.click(await screen.findByRole('button', { name: 'Homes' }));
    expect(await screen.findByText('Villa Lagos')).toBeTruthy();
    expect(screen.queryByText('Apartment 4')).toBeNull();

    // The owner sees him on the team; the link cannot be used twice.
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Field team' }));
    expect(await screen.findByText('Chinedu Obi')).toBeTruthy();
    openLink(token);
    expect((await screen.findByRole('alert')).textContent).toMatch(/already been used/);
  });

  it('lets an existing field worker join a second owner, and an owner cancel an invite', async () => {
    const user = userEvent.setup();
    render(<App />);
    const token = await makeInvite(user, 'Bisi', 'Cleaner');
    openLink(token);
    await user.click(await screen.findByRole('radio', { name: 'I already have a field account' }));
    await user.selectOptions(screen.getByLabelText('Your account'), 'Bisi Okonkwo');
    await user.click(screen.getByRole('button', { name: 'Join team' }));
    await waitFor(() => expect(store('clariva.field-links.v1')).toMatchObject([{ staffId: 'F1', principalId: 'O1' }]));
    expect(store('clariva.field-staff.v1') || []).toEqual([]);

    // A cancelled invite stops working.
    cleanup();
    window.history.replaceState({}, '', '/');
    render(<App />);
    const second = await makeInvite(user, 'Late', 'Cleaner');
    await user.click(screen.getByRole('button', { name: 'Cancel invite for Late' }));
    await waitFor(() => expect(store('clariva.invites.v1').find((invite) => invite.token === second).status).toBe('revoked'));
    openLink(second);
    expect((await screen.findByRole('alert')).textContent).toMatch(/cancelled/);
  });

  it('only lets an owner see and remove their own team', async () => {
    window.localStorage.setItem('clariva.field-links.v1', JSON.stringify([
      { id: 'FL-1', principalRole: 'owner', principalId: 'O1', staffId: 'F1', createdAt: '2026-11-01T00:00:00.000Z' },
      { id: 'FL-2', principalRole: 'owner', principalId: 'O2', staffId: 'F2', createdAt: '2026-11-01T00:00:00.000Z' },
    ]));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Owner', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Field team' }));
    expect(await screen.findByText('Bisi Okonkwo')).toBeTruthy();
    expect(screen.queryByText('Ibrahim Musa')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove Bisi Okonkwo from my team' }));
    await waitFor(() => expect(store('clariva.field-links.v1').map((link) => link.id)).toEqual(['FL-2']));
  });
});
