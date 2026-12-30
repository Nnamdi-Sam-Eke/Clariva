import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockResend = vi.fn();
const mockCheck = vi.fn();

vi.mock('../lib/auth', () => ({
  resendVerification: (...args) => mockResend(...args),
  checkVerification: (...args) => mockCheck(...args),
}));

import VerifyEmailScreen from './VerifyEmailScreen';

const setup = (props = {}) => render(
  <VerifyEmailScreen email="ada@test.com" onVerified={vi.fn()} onSignOut={vi.fn()} {...props} />,
);

describe('VerifyEmailScreen', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says which address to confirm and that a link was sent after sign-up', () => {
    setup({ alreadySent: true });
    expect(screen.getByRole('heading', { name: 'Verify your email' })).toBeTruthy();
    expect(screen.getByText('ada@test.com', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('We sent a verification link to ada@test.com.');
    expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeTruthy();
  });

  it('offers to send the first email when someone signs in with an unverified older account', () => {
    setup({ alreadySent: false });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send verification email' })).toBeTruthy();
  });

  it('opens the workspace once the email is verified', async () => {
    const user = userEvent.setup();
    const onVerified = vi.fn();
    const session = { user: { uid: 'u1' }, profile: { role: 'owner' } };
    mockCheck.mockResolvedValue({ verified: true, session });
    setup({ onVerified });
    await user.click(screen.getByRole('button', { name: 'I’ve verified — continue' }));
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith(session));
  });

  it('stays put and says so when the email is not verified yet', async () => {
    const user = userEvent.setup();
    const onVerified = vi.fn();
    mockCheck.mockResolvedValue({ verified: false });
    setup({ onVerified });
    await user.click(screen.getByRole('button', { name: 'I’ve verified — continue' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Not verified yet/);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('shows an error when the check fails', async () => {
    const user = userEvent.setup();
    mockCheck.mockRejectedValue({ code: 'auth/network-request-failed' });
    setup();
    await user.click(screen.getByRole('button', { name: 'I’ve verified — continue' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Network error/);
  });

  it('resends the email, then makes the person wait before sending again', async () => {
    const user = userEvent.setup();
    mockResend.mockResolvedValue(undefined);
    setup({ alreadySent: true, cooldownSeconds: 2 });
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
    expect(mockResend).toHaveBeenCalledTimes(1);
    const waiting = await screen.findByRole('button', { name: /Resend email in \d+s/ });
    expect(waiting.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/Verification link sent to ada@test.com/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Resend verification email' }).disabled).toBe(false), { timeout: 4000 });
  });

  it('shows an error when the email cannot be sent', async () => {
    const user = userEvent.setup();
    mockResend.mockRejectedValue({ code: 'auth/too-many-requests' });
    setup({ alreadySent: true });
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many attempts/);
    expect(screen.getByRole('button', { name: 'Resend verification email' }).disabled).toBe(false);
  });

  it('checks quietly when the person comes back to the page', async () => {
    const onVerified = vi.fn();
    const session = { user: { uid: 'u1' }, profile: null };
    mockCheck.mockResolvedValue({ verified: true, session });
    setup({ onVerified });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith(session));

    // A quiet check that finds nothing shows no error.
    mockCheck.mockResolvedValue({ verified: false });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('can sign out to use a different account, or continue in the demo', async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    const onContinueDemo = vi.fn();
    setup({ onSignOut, onContinueDemo });
    await user.click(screen.getByRole('button', { name: 'Use a different account' }));
    expect(onSignOut).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Continue offline/ }));
    expect(onContinueDemo).toHaveBeenCalled();
  });
});
