import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockSignIn = vi.fn();
const mockSignUp = vi.fn();

vi.mock('../lib/auth', () => ({
  signIn: (...args) => mockSignIn(...args),
  signUp: (...args) => mockSignUp(...args),
}));

import AuthScreen from './AuthScreen';

describe('AuthScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders sign-in by default and can switch to sign-up', async () => {
    const user = userEvent.setup();
    render(<AuthScreen onAuthenticated={vi.fn()} onContinueDemo={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Sign up' }));
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(screen.getByText(/Full name/i)).toBeTruthy();
    expect(screen.getByText(/Role/i)).toBeTruthy();
  });

  it('submits sign-in and calls onAuthenticated', async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    mockSignIn.mockResolvedValue({
      user: { uid: 'u1' },
      profile: { role: 'owner', name: 'Ada' },
    });

    render(<AuthScreen onAuthenticated={onAuthenticated} onContinueDemo={vi.fn()} />);

    await user.type(screen.getByLabelText ? screen.getAllByRole('textbox')[0] : screen.getByRole('textbox'), 'a@test.com');
    // password field
    const password = document.querySelector('input[type="password"]');
    await user.type(password, 'secret12');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(mockSignIn).toHaveBeenCalledWith({ email: 'a@test.com', password: 'secret12' });
      expect(onAuthenticated).toHaveBeenCalled();
    });
  });

  it('shows Firebase error messages cleanly', async () => {
    const user = userEvent.setup();
    mockSignIn.mockRejectedValue({ code: 'auth/network-request-failed', message: 'Firebase: Error (auth/network-request-failed).' });

    render(<AuthScreen onAuthenticated={vi.fn()} onContinueDemo={vi.fn()} />);

    const emailInputs = screen.getAllByRole('textbox');
    await user.type(emailInputs[0], 'a@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('Continue offline (demo) calls onContinueDemo', async () => {
    const user = userEvent.setup();
    const onContinueDemo = vi.fn();
    render(<AuthScreen onAuthenticated={vi.fn()} onContinueDemo={onContinueDemo} />);

    await user.click(screen.getByRole('button', { name: /Continue offline/i }));
    expect(onContinueDemo).toHaveBeenCalled();
  });

  it('sign-up collects name, role, and calls signUp', async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    mockSignUp.mockResolvedValue({
      user: { uid: 'u9' },
      profile: { role: 'agent', name: 'Sam' },
    });

    render(<AuthScreen onAuthenticated={onAuthenticated} onContinueDemo={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Sign up' }));

    const textboxes = screen.getAllByRole('textbox');
    // name then email
    await user.type(textboxes[0], 'Sam Adeyemi');
    await user.type(textboxes[1], 'sam@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');

    const roleSelect = screen.getByRole('combobox');
    await user.selectOptions(roleSelect, 'agent');

    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'sam@test.com',
        password: 'secret12',
        name: 'Sam Adeyemi',
        role: 'agent',
      });
      expect(onAuthenticated).toHaveBeenCalled();
    });
  });
});
