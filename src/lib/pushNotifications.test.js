import { describe, expect, it } from 'vitest';
import { isAllowedOneSignalOrigin, isOneSignalOriginError } from './pushNotifications';

describe('OneSignal origin guards', () => {
  it('detects OneSignal origin mismatch errors', () => {
    expect(isOneSignalOriginError(new Error('Can only be used on: https://clariva-bay.vercel.app'))).toBe(true);
    expect(isOneSignalOriginError(new Error('Network error'))).toBe(false);
  });

  it('skips preview/local origins and allows production origins by default', () => {
    expect(isAllowedOneSignalOrigin('https://ais-dev-tloytrahksblmbqtvafuv3-780856460185.europe-west3.run.app')).toBe(false);
    expect(isAllowedOneSignalOrigin('https://ais-pre-tloytrahksblmbqtvafuv3-780856460185.europe-west3.run.app')).toBe(false);
    expect(isAllowedOneSignalOrigin('http://localhost:3000')).toBe(false);
    expect(isAllowedOneSignalOrigin('https://clariva-bay.vercel.app')).toBe(true);
  });
});
