const ONESIGNAL_SCRIPT_SRC = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
const SUBSCRIBED_STORAGE_PREFIX = 'clariva.onesignal-opted-in.';

/** Human-friendly label for the current browser/device. */
export function detectDeviceLabel(userAgent = '') {
  const ua = String(userAgent || '');
  const os = /iPhone/i.test(ua) ? 'iPhone'
    : /iPad/i.test(ua) ? 'iPad'
      : /Android/i.test(ua) ? 'Android'
        : /Macintosh|Mac OS X/i.test(ua) ? 'Mac'
          : /Windows/i.test(ua) ? 'Windows'
            : /Linux/i.test(ua) ? 'Linux'
              : 'Device';
  const browser = /Edg\//i.test(ua) ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua) ? 'Chrome'
      : /Firefox\//i.test(ua) ? 'Firefox'
        : /Safari\//i.test(ua) && !/Chrome\//i.test(ua) ? 'Safari'
          : 'Browser';
  return `${os} ${browser}`.slice(0, 80);
}

/** iOS Safari only allows Web Push when the web app is launched from the Home Screen. */
export function isIOSStandaloneNeeded({ userAgent = '', isStandalone = false } = {}) {
  return /iphone|ipad|ipod/i.test(String(userAgent || '')) && !isStandalone;
}

export function isPushSupported() {
  return typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
}

export function getOneSignalAppId() {
  return String(import.meta.env?.VITE_ONESIGNAL_APP_ID || '').trim();
}

export function isOneSignalOriginError(error) {
  return /can only be used on/i.test(String(error?.message || error || ''));
}

export function isAllowedOneSignalOrigin(currentOrigin = typeof window !== 'undefined' ? window.location.origin : '') {
  const origin = String(currentOrigin || '').trim();
  if (!origin) return false;
  const configured = String(import.meta.env?.VITE_ONESIGNAL_ALLOWED_ORIGINS || '')
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (configured.length) {
    return configured.includes(origin.replace(/\/+$/, ''));
  }
  try {
    const { hostname } = new URL(origin);
    if (
      hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname === '[::1]'
      || hostname.endsWith('.run.app')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true,
  );
}

export function getStoredOptIn(uid) {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${SUBSCRIBED_STORAGE_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function setStoredOptIn(uid, optedIn) {
  if (!uid || typeof window === 'undefined') return;
  try {
    if (optedIn) window.localStorage.setItem(`${SUBSCRIBED_STORAGE_PREFIX}${uid}`, '1');
    else window.localStorage.removeItem(`${SUBSCRIBED_STORAGE_PREFIX}${uid}`);
  } catch {
    // Storage may be restricted in private browsing.
  }
}

let sdkLoadPromise = null;
let originBlockedMessage = '';

async function ensureServiceWorkerReady(timeoutMs = 4000) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    let registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) {
      registration = await navigator.serviceWorker.register('/OneSignalSDKWorker.js', { scope: '/' });
    }
    if (registration?.active) return registration;
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => { setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    return ready?.active ? ready : null;
  } catch {
    return null;
  }
}

function loadOneSignalSDK() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const appId = getOneSignalAppId();
  if (!appId || !isPushSupported()) return Promise.resolve(null);
  if (originBlockedMessage || !isAllowedOneSignalOrigin()) return Promise.resolve(null);
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise((resolve) => {
    ensureServiceWorkerReady().then((registration) => {
      // Avoid OneSignal [WM] "No SW registration for postMessage" warning when SW isn't active.
      if (!registration || !registration.active) {
        sdkLoadPromise = null;
        resolve(null);
        return;
      }

      window.OneSignalDeferred = window.OneSignalDeferred || [];

      const existing = document.querySelector(`script[src="${ONESIGNAL_SCRIPT_SRC}"]`);
      if (!existing) {
        const script = document.createElement('script');
        script.src = ONESIGNAL_SCRIPT_SRC;
        script.defer = true;
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
      }

      window.OneSignalDeferred.push(async (OneSignal) => {
        try {
          await OneSignal.init({
            appId,
            serviceWorkerPath: '/OneSignalSDKWorker.js',
            serviceWorkerParam: { scope: '/' },
            notifyButton: { enable: false },
          });
          resolve(OneSignal);
        } catch (error) {
          if (isOneSignalOriginError(error)) {
            originBlockedMessage = 'Push notifications are only active on the live Clariva domain configured in OneSignal.';
            console.warn('OneSignal skipped on non-configured origin:', error?.message || error);
          } else {
            console.warn('OneSignal could not be initialized:', error?.message || error);
          }
          resolve(null);
        }
      });
    });
  });

  return sdkLoadPromise;
}

/** Links the current browser session to a Firebase Auth uid in OneSignal. */
export async function loginOneSignal(uid) {
  if (!uid || !getOneSignalAppId()) return false;
  const OneSignal = await loadOneSignalSDK();
  if (!OneSignal) return false;
  try {
    await OneSignal.login(uid);
    return true;
  } catch (error) {
    console.error('OneSignal login failed', error);
    return false;
  }
}

/** Unlinks the current browser session on sign-out. */
export async function logoutOneSignal() {
  if (!getOneSignalAppId() || !sdkLoadPromise) return;
  const OneSignal = await sdkLoadPromise;
  if (!OneSignal) return;
  try {
    await OneSignal.logout();
  } catch {
    // Best-effort cleanup on sign-out.
  }
}

/** Reads whether this browser is currently opted in to OneSignal Web Push. */
export async function getOneSignalOptedIn(uid) {
  if (!getOneSignalAppId() || !isPushSupported()) return getStoredOptIn(uid);
  const OneSignal = await loadOneSignalSDK();
  if (!OneSignal) return getStoredOptIn(uid);
  const optedIn = Boolean(OneSignal.User?.PushSubscription?.optedIn);
  setStoredOptIn(uid, optedIn);
  return optedIn;
}

/** Prompts for browser notification permission and opts this device in to OneSignal push alerts. */
export async function enableDevicePush({ uid }) {
  if (!uid) return { ok: false, reason: 'auth-required', message: 'Sign in first to enable push notifications on this device.' };
  if (isIOSStandaloneNeeded({ userAgent: navigator.userAgent, isStandalone: isStandaloneMode() })) {
    return {
      ok: false,
      reason: 'ios-install-required',
      message: 'On iPhone or iPad, tap Share → Add to Home Screen first, then enable push alerts from the installed app.',
    };
  }
  if (!isPushSupported()) {
    return { ok: false, reason: 'unsupported', message: 'This browser does not support Web Push notifications.' };
  }
  if (!getOneSignalAppId()) {
    return {
      ok: false,
      reason: 'missing-app-id',
      message: 'Set VITE_ONESIGNAL_APP_ID from your OneSignal dashboard (Settings → Keys & IDs) to enable live push alerts.',
    };
  }
  if (originBlockedMessage || !isAllowedOneSignalOrigin()) {
    return {
      ok: false,
      reason: 'origin-not-allowed',
      message: originBlockedMessage || 'Background push alerts are only active on the live Clariva domain (not in preview URLs).',
    };
  }

  const OneSignal = await loadOneSignalSDK();
  if (!OneSignal) {
    return {
      ok: false,
      reason: originBlockedMessage ? 'origin-not-allowed' : 'sdk-load-failed',
      message: originBlockedMessage || 'Could not load OneSignal push service. Check your connection and try again.',
    };
  }

  await OneSignal.login(uid);
  const granted = await OneSignal.Notifications.requestPermission();
  if (!granted && Notification.permission !== 'granted') {
    return {
      ok: false,
      reason: 'denied',
      message: 'Notification permission was blocked. Allow notifications in your browser settings to receive push alerts.',
    };
  }
  await OneSignal.User.PushSubscription.optIn();
  setStoredOptIn(uid, true);

  return { ok: true, deviceLabel: detectDeviceLabel(navigator.userAgent) };
}

/** Opts this device out of OneSignal push alerts without affecting the user's other devices. */
export async function disableDevicePush({ uid }) {
  if (!uid) return { ok: false };
  setStoredOptIn(uid, false);
  if (!getOneSignalAppId()) return { ok: true };
  const OneSignal = await loadOneSignalSDK();
  if (!OneSignal) return { ok: true };
  try {
    await OneSignal.User.PushSubscription.optOut();
  } catch {
    // Best-effort opt-out.
  }
  return { ok: true };
}

/** Subscribes to foreground notifications received while Clariva is the active tab. */
export async function listenForegroundPush(onMessageReceived) {
  if (!getOneSignalAppId() || !isPushSupported()) return () => {};
  const OneSignal = await loadOneSignalSDK();
  if (!OneSignal?.Notifications?.addEventListener) return () => {};

  const handler = (event) => {
    const notification = event?.notification;
    if (!notification) return;
    onMessageReceived?.({
      title: notification.title || 'New update',
      body: notification.body || '',
      data: notification.additionalData || {},
    });
  };
  OneSignal.Notifications.addEventListener('foregroundWillDisplay', handler);
  return () => {
    try {
      OneSignal.Notifications.removeEventListener('foregroundWillDisplay', handler);
    } catch {
      // Ignore cleanup error if SDK unloaded.
    }
  };
}
