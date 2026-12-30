import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';

const role = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));

describe('Legal pages in the app', () => {
  afterEach(() => window.history.pushState({}, '', '/'));

  it.each([['terms', 'Terms of Service'], ['privacy', 'Privacy Policy']])('opens ?page=%s without signing in', async (page, title) => {
    window.history.pushState({}, '', `/?page=${page}`);
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('banner', { name: /./ })).toBeNull();
  });

  it('ignores an unknown page value and shows the app as usual', async () => {
    window.history.pushState({}, '', '/?page=something');
    render(<App />);
    expect(await screen.findByRole('main')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: 'Terms of Service' })).toBeNull();
  });

  it('puts links to both pages in every role’s Settings', async () => {
    const user = userEvent.setup();
    render(<App />);
    for (const name of ['Agent', 'Owner', 'Client', 'On-site']) {
      await role(user, name);
      await user.click(await screen.findByRole('button', { name: /^Settings\b/ }));
      const legal = await screen.findByRole('region', { name: 'Legal' });
      expect(within(legal).getByRole('link', { name: /Terms of Service/ }).getAttribute('href')).toBe('?page=terms');
      expect(within(legal).getByRole('link', { name: /Privacy Policy/ }).getAttribute('href')).toBe('?page=privacy');
    }
  }, 60000);
});
