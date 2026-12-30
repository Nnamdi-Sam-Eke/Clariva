import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// To check the suite on any day of the year: CLARIVA_TEST_NOW=2027-01-31T12:00:00Z npx vitest run
// (add TZ=Africa/Lagos or another zone to check time zones too). Only the clock is frozen. It is
// pinned here, before any test file imports the app, because data.js fixes "today" when it loads.
if (process.env.CLARIVA_TEST_NOW) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(process.env.CLARIVA_TEST_NOW));
}

if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: window.innerWidth <= 980 && query.includes('max-width: 980px'),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  });
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.removeAttribute('data-role');
});
