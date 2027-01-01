import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';

const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));
const nav = async (user, name) => user.click(await screen.findByRole('button', { name: new RegExp(`^${name}\\b`) }));
const stepRow = (card, title) => within(card).getAllByRole('listitem').find((item) => item.textContent.includes(title));
const guide = () => screen.queryByRole('region', { name: /Welcome|Getting started|all set/ });

describe('Getting-started guide in the app', () => {
  it('stays out of the offline demo until it is asked for in Settings', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await screen.findByRole('main');
    expect(guide()).toBeNull();

    await nav(user, 'Settings');
    await user.click(await screen.findByRole('button', { name: 'Show setup guide' }));
    const card = await screen.findByRole('region', { name: /Getting started|Welcome/ });
    expect(within(card).getAllByRole('listitem')).toHaveLength(3);
  });

  it('ticks a step when the real thing happens, and remembers being hidden', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await role(user, 'Client');
    await nav(user, 'Settings');
    await user.click(await screen.findByRole('button', { name: 'Show setup guide' }));
    let card = await screen.findByRole('region', { name: /Getting started|Welcome/ });
    expect(stepRow(card, 'Browse stays').textContent).toContain('not done yet');

    // Opening the Explore page is what completes "Browse stays".
    await user.click(within(card).getByRole('button', { name: 'Explore stays: Browse stays' }));
    await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 8000 });
    await nav(user, 'My Stays');
    card = await screen.findByRole('region', { name: /Getting started|Welcome/ });
    expect(stepRow(card, 'Browse stays').textContent).toContain('— done');

    await user.click(within(card).getByRole('button', { name: 'Hide guide' }));
    expect(guide()).toBeNull();

    // Hidden stays hidden after a reload.
    unmount();
    render(<App />);
    await role(user, 'Client');
    await screen.findByRole('main');
    expect(guide()).toBeNull();
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('clariva.guide.v1'))['client:G1']).toMatchObject({ hidden: true }));
  });

  it('shows each role its own steps', async () => {
    const user = userEvent.setup();
    render(<App />);
    const expectations = {
      Owner: ['Add your first listing', 'Connect an agent', 'Set your booking defaults', 'Invite on-site staff'],
      Agent: ['Complete your profile', 'Add your first listing', 'Share your catalogue link'],
      'On-site': ['Join a team', 'Complete a job', 'Check your inbox'],
    };
    for (const [name, titles] of Object.entries(expectations)) {
      await role(user, name);
      await nav(user, 'Settings');
      await user.click(await screen.findByRole('button', { name: 'Show setup guide' }));
      const card = await screen.findByRole('region', { name: /Getting started|Welcome/ });
      titles.forEach((title) => expect(within(card).getByText(new RegExp(title))).toBeTruthy());
    }
  }, 60000);
});
