import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

/**
 * In-app install button for desktop, Android, and iOS Safari.
 * Automatically hides when already running as an installed standalone app.
 */
export default function PWAInstallButton({ compact = false, variant = 'ghost' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        className={`btn btn-${variant}${compact ? ' pwa-install-compact' : ''}`}
        onClick={install}
        aria-label="Install Clariva app"
        title="Install Clariva on this device"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
        <span>{compact ? 'Install' : 'Install Clariva'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className={`btn btn-${variant}${compact ? ' pwa-install-compact' : ''}`}
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install Clariva on iPhone or iPad"
        >
          <span>{compact ? 'Install' : 'Install on iOS'}</span>
        </button>

        {showIOSGuide && (
          <div className="pwa-modal-backdrop" role="presentation" onClick={() => setShowIOSGuide(false)}>
            <div
              className="card pwa-ios-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-ios-title"
              onClick={(event) => event.stopPropagation()}
            >
              <h3 id="pwa-ios-title">Install Clariva on iPhone / iPad</h3>
              <ol className="pwa-ios-steps">
                <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Open Clariva from your Home Screen to enable push alerts.</li>
              </ol>
              <button type="button" className="btn btn-primary" onClick={() => setShowIOSGuide(false)}>
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
