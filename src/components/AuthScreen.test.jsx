import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LEGAL_VERSION } from '../legal/content';

const mockSignIn = vi.fn();
const mockSignUp = vi.fn();
const mockSendReset = vi.fn();

vi.mock('../lib/auth', () => ({
  signIn: (...args) => mockSignIn(...args),
  signUp: (...args) => mockSignUp(...args),
  sendPasswordReset: (...args) => mockSendReset(...args),
}));

import AuthScreen from './AuthScreen';

describe('AuthScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders sign-in by default and can switch to sign-up', async () => {
    const user = userEvent.setup();
    render(<AuthScreen onAuthenticated={vi.fn()} onContinueDemo={vi.fn()} />);

    const signInTab = screen.getByRole('tab', { name: 'Sign in' });
    const signUpTab = screen.getByRole('tab', { name: 'Sign up' });
    expect(signInTab.getAttribute('aria-selected')).toBe('true');
    expect(signUpTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    await user.click(signUpTab);
    expect(signUpTab.getAttribute('aria-selected')).toBe('true');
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
    await user.click(screen.getByRole('tab', { name: 'Sign up' }));

    const textboxes = screen.getAllByRole('textbox');
    // name then email
    await user.type(textboxes[0], 'Sam Adeyemi');
    await user.type(textboxes[1], 'sam@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');

    const roleSelect = screen.getByRole('combobox');
    await user.selectOptions(roleSelect, 'agent');
    await user.click(screen.getByRole('checkbox', { name: /I agree to the Terms of Service/ }));

    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'sam@test.com',
        password: 'secret12',
        name: 'Sam Adeyemi',
        role: 'agent',
        termsVersion: LEGAL_VERSION,
      });
      expect(onAuthenticated).toHaveBeenCalled();
    });
  });

  it('shows the right messages for common sign-in failures', async () => {
    const user = userEvent.setup();
    mockSignIn.mockRejectedValue({ code: 'auth/too-many-requests' });
    render(<AuthScreen onAuthenticated={vi.fn()} />);
    await user.type(screen.getAllByRole('textbox')[0], 'a@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many attempts/);
  });

  it('sends a password reset link and confirms without revealing whether the account exists', async () => {
    const user = userEvent.setup();
    mockSendReset.mockResolvedValue(undefined);
    render(<AuthScreen onAuthenticated={vi.fn()} />);

    await user.type(screen.getByRole('textbox'), 'ada@test.com');
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
    // The reset form keeps the email, drops the password and says what it does.
    expect(screen.getByText('Reset your password')).toBeTruthy();
    expect(screen.getByRole('textbox').value).toBe('ada@test.com');
    expect(document.querySelector('input[type="password"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(mockSendReset).toHaveBeenCalledWith('ada@test.com'));
    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/If an account exists for ada@test.com/);
    expect(screen.queryByRole('button', { name: 'Send reset link' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(document.querySelector('input[type="password"]')).toBeTruthy();
  });

  it('lets someone fix a mistyped reset email and shows errors', async () => {
    const user = userEvent.setup();
    mockSendReset.mockRejectedValueOnce({ code: 'auth/invalid-email' }).mockResolvedValueOnce(undefined);
    render(<AuthScreen onAuthenticated={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await user.type(screen.getByRole('textbox'), 'ada@test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/does not look right/);
    await user.type(screen.getByRole('textbox'), '.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await screen.findByRole('status');
    await user.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeTruthy();
  });

  it('hands a new, unverified sign-up to the app with the verification flag', async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    mockSignUp.mockResolvedValue({ user: { uid: 'u1', emailVerified: false }, profile: { role: 'owner' }, verificationSent: true });
    render(<AuthScreen onAuthenticated={onAuthenticated} />);
    await user.click(screen.getByRole('tab', { name: 'Sign up' }));
    const [nameBox, emailBox] = screen.getAllByRole('textbox');
    await user.type(nameBox, 'Ada');
    await user.type(emailBox, 'ada@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');
    await user.click(screen.getByRole('checkbox', { name: /I agree/ }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(expect.objectContaining({ verificationSent: true })));
  });

  it('will not create an account until the terms are agreed to', async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    mockSignUp.mockResolvedValue({ user: { uid: 'u2' }, profile: { role: 'owner' } });
    render(<AuthScreen onAuthenticated={onAuthenticated} />);
    await user.click(screen.getByRole('tab', { name: 'Sign up' }));
    const [nameBox, emailBox] = screen.getAllByRole('textbox');
    await user.type(nameBox, 'Ada');
    await user.type(emailBox, 'ada@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');

    const agree = screen.getByRole('checkbox', { name: /I agree/ });
    expect(agree.checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/agree to the Terms of Service and Privacy Policy/);
    expect(mockSignUp).not.toHaveBeenCalled();
    expect(onAuthenticated).not.toHaveBeenCalled();

    await user.click(agree);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
  });

  it('links to the terms and privacy pages in new tabs, on sign-in and sign-up', async () => {
    const user = userEvent.setup();
    render(<AuthScreen onAuthenticated={vi.fn()} />);
    const legal = screen.getByRole('navigation', { name: 'Legal' });
    const terms = within(legal).getByRole('link', { name: /Terms/ });
    const privacy = within(legal).getByRole('link', { name: /Privacy/ });
    expect(terms.getAttribute('href')).toBe('?page=terms');
    expect(privacy.getAttribute('href')).toBe('?page=privacy');
    [terms, privacy].forEach((link) => {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
    });
    // The agreement checkbox only appears when signing up.
    expect(screen.queryByRole('checkbox')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Sign up' }));
    const agree = screen.getByRole('checkbox', { name: /I agree/ }).closest('label');
    expect(within(agree).getByRole('link', { name: /Terms of Service/ }).getAttribute('href')).toBe('?page=terms');
    expect(within(agree).getByRole('link', { name: /Privacy Policy/ }).getAttribute('href')).toBe('?page=privacy');
  });

  it('can be fixed to one account type, open on sign-up and say why the person is here', async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ user: { uid: 'u9' }, profile: { role: 'field' } });
    render(<AuthScreen onAuthenticated={vi.fn()} lockedRole="field" startMode="signup" notice="Ada invited you to join their team." />);
    expect(screen.getByText('Create your account')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('Ada invited you to join their team.');
    expect(screen.queryByText('Role')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();

    const [nameBox, emailBox] = screen.getAllByRole('textbox');
    await user.type(nameBox, 'Bola');
    await user.type(emailBox, 'bola@test.com');
    await user.type(document.querySelector('input[type="password"]'), 'secret12');
    await user.click(screen.getByRole('checkbox', { name: /I agree/ }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(mockSignUp).toHaveBeenCalledWith(expect.objectContaining({ role: 'field', email: 'bola@test.com' })));
  });

  it('keeps the role choice when nothing fixes it', () => {
    render(<AuthScreen onAuthenticated={vi.fn()} startMode="signup" />);
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });
});
