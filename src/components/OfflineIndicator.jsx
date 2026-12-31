import { useOnlineStatus } from '../hooks/useOnlineStatus';

/** Non-intrusive connectivity banner shown only when the browser goes offline. */
export default function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="offline-indicator" role="status" aria-live="polite">
      <span className="offline-dot" aria-hidden="true" />
      <span>Offline — showing cached data</span>
    </div>
  );
}
