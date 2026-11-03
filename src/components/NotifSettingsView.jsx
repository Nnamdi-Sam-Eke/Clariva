export default function NotifSettingsView({ context }) {
  const { notifPrefs, setNotifPrefs, requestBrowserNotifyPermission, setStatusMessage } = context;
  const prefs = notifPrefs || { messages: true, tasks: true, calendar: true, desktop: true, mobile: true };

  const toggle = (key) => {
    setNotifPrefs?.((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notification preferences</h1>
          <div className="page-sub">Control desktop/mobile alerts for messages, tasks, and calendar changes.</div>
        </div>
      </div>
      <div className="card" style={{ padding: 16, maxWidth: 480 }}>
        {[
          ['messages', 'Messages'],
          ['tasks', 'Task updates'],
          ['calendar', 'Calendar / booking changes'],
          ['desktop', 'Desktop (web push / browser)'],
          ['mobile', 'Mobile push (when app installed)'],
        ].map(([key, label]) => (
          <label key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--line, #eee)', cursor: 'pointer' }}>
            <span>{label}</span>
            <input type="checkbox" checked={!!prefs[key]} onChange={() => toggle(key)} />
          </label>
        ))}
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 16 }}
          onClick={() => {
            requestBrowserNotifyPermission?.();
            setStatusMessage?.('Browser notification permission requested.');
          }}
        >
          Enable browser notifications
        </button>
        <p className="readonly-note" style={{ marginTop: 12 }}>
          Mobile push needs a packaged app + FCM. Desktop uses the browser Notification API when allowed.
        </p>
      </div>
    </div>
  );
}
