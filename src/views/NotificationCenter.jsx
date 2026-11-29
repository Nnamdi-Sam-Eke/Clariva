import { useState } from 'react';
import { CATEGORIES, forRecipient } from '../lib/notifications';

const label = Object.fromEntries(CATEGORIES.map((item) => [item.key, item.label]));
const when = (iso) => {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** Every notification for the signed-in role, newest first. Works the same for all four roles. */
export default function NotificationCenter({ context }) {
  const {
    notifications = [], me, openNotification, markAllNotificationsRead, clearReadNotifications, go,
  } = context;
  const [filter, setFilter] = useState('all');
  const mine = forRecipient(notifications, me);
  const shown = filter === 'all' ? mine : filter === 'unread' ? mine.filter((item) => !item.readAt) : mine.filter((item) => item.category === filter);
  const unread = mine.filter((item) => !item.readAt).length;

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Notifications</h1>
          <div className="page-sub">{unread ? `${unread} unread` : 'You’re all caught up'}</div>
        </div>
        <div className="day-controls-buttons">
          <button type="button" className="btn btn-ghost" onClick={markAllNotificationsRead} disabled={!unread}>Mark all as read</button>
          <button type="button" className="btn btn-ghost" onClick={clearReadNotifications} disabled={mine.every((item) => !item.readAt)}>Clear read</button>
          <button type="button" className="btn btn-ghost" onClick={() => go('notif-settings')}>Notification settings</button>
        </div>
      </div>

      <div className="notif-filters" role="group" aria-label="Filter notifications">
        {[['all', 'All'], ['unread', 'Unread'], ...CATEGORIES.map((item) => [item.key, item.label])].map(([key, text]) => (
          <button key={key} type="button" className={`day-action${filter === key ? ' on' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{text}</button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="card" style={{ padding: 20 }}><p className="readonly-note">{mine.length === 0 ? 'Nothing yet. Bookings, messages, tasks and updates will show up here.' : 'Nothing matches this filter.'}</p></div>
      ) : (
        <ul className="notif-list">
          {shown.map((item) => (
            <li key={item.id} className={item.readAt ? 'notif read' : 'notif unread'}>
              <button type="button" className="notif-main" onClick={() => openNotification(item)}>
                <span className="notif-dot" aria-hidden="true" />
                <span className="notif-text">
                  <strong>{item.title}</strong>
                  {item.body && <span>{item.body}</span>}
                  <small>{label[item.category]} · {when(item.createdAt)}{item.readAt ? '' : ' · Unread'}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
