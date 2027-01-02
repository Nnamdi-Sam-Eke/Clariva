import { useEffect, useRef } from 'react';

/**
 * Accessible in-app confirmation modal card for permanent/irreversible actions.
 */
export default function ConfirmDialog({
  open,
  title = 'Are you sure?',
  description = '',
  warning = '',
  confirmLabel = 'Delete permanently',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const cancelBtnRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevActive = document.activeElement;
    cancelBtnRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (prevActive && typeof prevActive.focus === 'function') {
        try { prevActive.focus(); } catch { /* ignore */ }
      }
    };
  }, [busy, onCancel, open]);

  if (!open) return null;

  return (
    <div
      className="confirm-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel?.();
      }}
    >
      <div
        className="card confirm-dialog-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
      >
        <div className="confirm-dialog-head">
          <span className="confirm-dialog-badge" aria-hidden="true">!</span>
          <h2 id="confirm-dialog-title" className="confirm-dialog-title">{title}</h2>
        </div>
        <p id="confirm-dialog-desc" className="confirm-dialog-desc">{description}</p>
        {warning && (
          <div className="confirm-dialog-warning" role="note">{warning}</div>
        )}
        <div className="confirm-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
