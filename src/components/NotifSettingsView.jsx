import { CATEGORIES, CHANNELS } from '../lib/notifications';
import { getOneSignalAppId, isIOSStandaloneNeeded, isPushSupported, isStandaloneMode } from '../lib/pushNotifications';
import PWAInstallButton from './PWAInstallButton';

/** Per-person notification settings: which kinds of updates, which channels carry them, and this device's push registration. */
export default function NotifSettingsView({ context, embedded = false }) {
  const {
    myNotifPrefs,
    setMyNotifPref,
    requestBrowserNotifyPermission,
    setStatusMessage,
    go,
    isCloudAccount,
    pushDeviceState = {},
    enableDevicePush,
    disableDevicePush,
  } = context;
  const prefs = myNotifPrefs;
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  const pushSupported = isPushSupported();
  const oneSignalConfigured = Boolean(getOneSignalAppId());
  const iosInstallNeeded = typeof navigator !== 'undefined'
    && isIOSStandaloneNeeded({ userAgent: navigator.userAgent, isStandalone: isStandaloneMode() });

  const Row = ({ item }) => (
    <label className="notif-pref-row">
      <span>
        <strong>{item.label}</strong>
        <small>{item.hint}</small>
      </span>
      <input
        type="checkbox"
        aria-label={item.label}
        checked={prefs[item.key] !== false}
        onChange={(event) => setMyNotifPref(item.key, event.target.checked)}
      />
    </label>
  );

  const header = embedded ? (
    <div className="settings-subhead">
      <p className="readonly-note" style={{ margin: 0 }}>
        Choose what you hear about and how. These settings follow your account across devices.
      </p>
      <button type="button" className="btn btn-ghost" onClick={() => go('notifications')}>
        View notifications
      </button>
    </div>
  ) : (
    <div className="page-head">
      <div>
        <h1 className="page-title">Notification preferences</h1>
        <div className="page-sub">Choose what you hear about and how. These settings follow your account across devices.</div>
      </div>
      <button type="button" className="btn btn-ghost" onClick={() => go('notifications')}>Back to notifications</button>
    </div>
  );
  const content = (
    <div className="settings-grid">
      <section className="card settings-card" aria-label="What to notify me about">
        <h2>What to notify me about</h2>
          {CATEGORIES.map((item) => <Row key={item.key} item={item} />)}
        </section>
        <section className="card settings-card" aria-label="How to reach me">
          <h2>How to reach me</h2>
          {CHANNELS.map((item) => <Row key={item.key} item={item} />)}
          <div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                requestBrowserNotifyPermission?.();
                setStatusMessage?.('Browser notification permission requested.');
              }}
            >
              Allow browser alerts
            </button>
            <p className="readonly-note" style={{ marginTop: 10 }}>
              {permission === 'granted' ? 'Browser alerts are allowed.' : permission === 'denied' ? 'Browser alerts are blocked in your browser settings.' : permission === 'unsupported' ? 'This browser does not support alerts.' : 'Your browser will ask for permission.'}
              {' '}Email choices are saved for future email delivery.
            </p>
          </div>

          <div className="push-device-box" aria-label="Push alerts on this device">
            <div className="push-status-row">
              <strong>Background push alerts</strong>
              <span className={`pill ${pushDeviceState.registered ? 'pill-confirmed' : permission === 'denied' ? 'pill-rejected' : iosInstallNeeded ? 'pill-pending' : 'pill-cancelled'}`}>
                {pushDeviceState.registered
                  ? 'Subscribed'
                  : permission === 'denied'
                    ? 'Blocked'
                    : iosInstallNeeded
                      ? 'Add to Home Screen'
                      : !pushSupported
                        ? 'Unsupported'
                        : !oneSignalConfigured
                          ? 'Not configured'
                          : 'Ready'}
              </span>
            </div>
            <div className="push-device-actions">
              {isCloudAccount && enableDevicePush && (
                pushDeviceState.registered ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={pushDeviceState.busy}
                    onClick={disableDevicePush}
                  >
                    {pushDeviceState.busy ? 'Updating…' : 'Turn off push on this device'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={pushDeviceState.busy || permission === 'denied'}
                    onClick={enableDevicePush}
                  >
                    {pushDeviceState.busy ? 'Enabling…' : permission === 'denied' ? 'Blocked in browser' : 'Enable push on this device'}
                  </button>
                )
              )}
              <PWAInstallButton variant="ghost" />
            </div>
            <p className="push-status-text">
              {pushDeviceState.message
                || (!isCloudAccount
                  ? 'Sign in with a verified account to receive background push alerts on your phone, tablet, or laptop.'
                  : iosInstallNeeded
                    ? 'On iPhone or iPad, tap Share → Add to Home Screen first so iOS allows background push alerts.'
                    : permission === 'denied'
                      ? 'Notifications are blocked in your browser site settings. Open your browser lock/settings icon and switch Notifications to Allow, then reload.'
                      : pushDeviceState.registered
                        ? 'This device is subscribed via OneSignal for background push alerts even when Clariva is closed.'
                        : !pushSupported
                          ? 'This browser does not support Web Push notifications.'
                          : !oneSignalConfigured
                            ? 'OneSignal is ready — set VITE_ONESIGNAL_APP_ID to enable live push alerts on this device.'
                            : 'Get lock-screen alerts on this device even when Clariva is closed.')}
            </p>
          </div>
        </section>
      </div>
  );

  if (embedded) {
    return (
      <>
        {header}
        {content}
      </>
    );
  }

  return (
    <div className="view active">
      {header}
      {content}
    </div>
  );
}
