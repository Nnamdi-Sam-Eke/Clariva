import { describe, expect, it } from 'vitest';
import { authErrorMessage } from './authErrors';

describe('authErrorMessage', () => {
  it('turns known Firebase codes into plain messages', () => {
    expect(authErrorMessage({ code: 'auth/email-already-in-use' })).toMatch(/already registered/);
    expect(authErrorMessage({ code: 'auth/invalid-credential' })).toBe('Wrong email or password.');
    expect(authErrorMessage({ code: 'auth/wrong-password' })).toBe('Wrong email or password.');
    expect(authErrorMessage({ code: 'auth/invalid-email' })).toMatch(/does not look right/);
    expect(authErrorMessage({ code: 'auth/weak-password' })).toMatch(/at least 6/);
    expect(authErrorMessage({ code: 'auth/too-many-requests' })).toMatch(/Too many attempts/);
    expect(authErrorMessage({ code: 'auth/user-disabled' })).toMatch(/disabled/);
    expect(authErrorMessage({ code: 'auth/network-request-failed' })).toMatch(/Network error/);
    expect(authErrorMessage({ code: 'auth/no-current-user' })).toMatch(/Sign in again/);
  });

  it('falls back to the error text, then a generic message', () => {
    expect(authErrorMessage({ message: 'Odd failure' })).toBe('Odd failure');
    expect(authErrorMessage(undefined)).toBe('Something went wrong.');
  });
});
