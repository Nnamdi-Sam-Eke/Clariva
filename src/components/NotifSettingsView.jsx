import { CATEGORIES, CHANNELS } from '../lib/notifications';

/** Per-person notification settings: which kinds of updates, and which channels carry them. */
export default function NotifSettingsView({ context }) {
  const {
    myNotifPrefs, setMyNotifPref, requestBrowserNotifyPermission, setStatusMessage, go,
  } = context;
  const prefs = myNotifPrefs;
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';

  const Row = ({ item }) => (
    <label className="notif-pref-row">
      <span>
        <strong>{item.label}</strong>
        <small>{item.hint}</small>
      </span>
      <input type="checkbox" aria-label={item.label} checked={prefs[item.key] !== false} onChange={(event) => setMyNotifPref(item.key, event.target.checked)} />
    </label>
  );

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notification preferences</h1>
          <div className="page-sub">Choose what you hear about and how. These settings are just for you.</div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => go('notifications')}>Back to notifications</button>
      </div>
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
              className="btn btn-primary"
              onClick={() => {
                requestBrowserNotifyPermission?.();
                setStatusMessage?.('Browser notification permission requested.');
              }}
            >
              Allow browser alerts
            </button>
            <p className="readonly-note" style={{ marginTop: 10 }}>
              {permission === 'granted' ? 'Browser alerts are allowed.' : permission === 'denied' ? 'Browser alerts are blocked in your browser settings.' : permission === 'unsupported' ? 'This browser does not support alerts.' : 'Your browser will ask for permission.'}
              {' '}Email and phone push are saved as your choice now and start working when accounts move online.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
