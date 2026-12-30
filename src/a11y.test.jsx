import {
  render, screen, waitFor, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import App from './App';

/** Contrast and layout need a real browser, so they are covered by the token test and the browser audit; this checks names, roles, landmarks and ARIA. */
async function violations(root = document.body) {
  const result = await axe.run(root, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
}
const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));
const nav = async (user, name) => user.click(await screen.findByRole('button', { name: new RegExp(`^${name}\\b`) }));

describe('Accessibility of the main screens', () => {
  it('has one main landmark, a banner, a skip link and a named profile button', async () => {
    render(<App />);
    expect(await screen.findAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip.getAttribute('href')).toBe('#main-content');
    expect(document.getElementById('main-content')).toBe(screen.getByRole('main'));
    expect(screen.getByRole('button', { name: "View Sam Adeyemi's profile" })).toBeTruthy();
  });

  it('agent screens have no automatically detectable problems', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('main');
    expect(await violations()).toEqual([]);
    for (const view of ['Reservations', 'Listings', 'Tasks', 'Calendar', 'Settings']) {
      await nav(user, view);
      await waitFor(async () => expect(await violations()).toEqual([]), { timeout: 8000 });
    }
  }, 60000);

  it('owner, guest and on-site screens have no automatically detectable problems', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Owner');
    await nav(user, 'Financials');
    await screen.findByText('Management fee (15%)');
    expect(await violations()).toEqual([]);

    await role(user, 'Client');
    await nav(user, 'Explore Stays');
    await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 8000 });
    expect(await violations()).toEqual([]);

    await role(user, 'On-site');
    await nav(user, 'Calendar');
    await screen.findByRole('group', { name: /Calendar for/ }, { timeout: 8000 });
    expect(await violations()).toEqual([]);
  }, 60000);

  it('the listing drawer and the booking form have no automatically detectable problems', async () => {
    const user = userEvent.setup();
    render(<App />);
    await role(user, 'Client');
    await nav(user, 'Explore Stays');
    await user.click(await screen.findByRole('button', { name: 'Villa Lagos', exact: true }, { timeout: 8000 }));
    const drawer = await screen.findByRole('dialog', { name: 'Villa Lagos' });
    expect(await violations()).toEqual([]);
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('separator', { name: 'Resize listing details panel' }).getAttribute('tabindex')).toBe('0');
    await user.click(within(drawer).getByRole('button', { name: 'Book now' }));
    await screen.findByRole('dialog', { name: 'Request to book Villa Lagos' });
    expect(await violations()).toEqual([]);
  }, 60000);

  it('the getting-started card has no automatically detectable problems for any role', async () => {
    const user = userEvent.setup();
    render(<App />);
    for (const name of ['Owner', 'Agent', 'Client', 'On-site']) {
      await role(user, name);
      await nav(user, 'Settings');
      await user.click(await screen.findByRole('button', { name: 'Show setup guide' }));
      await screen.findByRole('region', { name: /Getting started|Welcome/ });
      expect(await violations()).toEqual([]);
    }
  }, 60000);
});
