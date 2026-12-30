import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSession = { current: null };
const mockSignOut = vi.fn();
const mockWatchers = [];

vi.mock('./lib/firebase', () => ({
  auth: { currentUser: null }, db: {}, storage: {}, functions: {}, default: {},
}));
vi.mock('./lib/auth', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    watchAuth: (callback) => {
      mockWatchers.push(callback);
      callback(mockSession.current);
      return () => {};
    },
    signOut: (...args) => mockSignOut(...args),
  };
});

describe('Verify-email gate in the app', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('MODE', 'production');
    mockSignOut.mockReset();
    mockWatchers.length = 0;
  });

  it('holds an unverified person on the verify screen instead of the workspace', async () => {
    mockSession.current = { user: { uid: 'u1', email: 'ada@test.com', emailVerified: false }, profile: { role: 'owner' } };
    const { default: App } = await import('./App');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeTruthy();
    expect(screen.getByText('ada@test.com', { selector: 'strong' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByText('Revenue collected')).toBeNull();
  });

  it('returns to sign-in when they choose a different account', async () => {
    mockSession.current = { user: { uid: 'u1', email: 'ada@test.com', emailVerified: false }, profile: null };
    mockSignOut.mockImplementation(async () => { mockWatchers.forEach((callback) => callback(null)); });
    const user = userEvent.setup();
    const { default: App } = await import('./App');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Use a different account' }));
    expect(mockSignOut).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Verify your email' })).toBeNull();
  });

  it('shows sign-in when nobody is signed in', async () => {
    mockSession.current = null;
    const { default: App } = await import('./App');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Connecting…')).toBeNull());
  });
});
