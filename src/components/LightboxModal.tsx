import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { isSafeImageUrl } from '../lib/studio-logic';

interface LightboxModalProps {
  url: string | null;
  title: string;
  subtitle: string;
  onClose: () => void;
}

export function LightboxModal({ url, title, subtitle, onClose }: LightboxModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const validUrl = url && isSafeImageUrl(url) ? url : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (validUrl) {
      if (!dialog.open) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
  }, [validUrl]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={title || 'Image preview'}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-5xl overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--text)] shadow-[0_18px_48px_rgba(0,0,0,0.45)] open:flex open:flex-col"
    >
      {validUrl && (
        <>
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-3.5">
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-medium text-[var(--text)]">{title}</h2>
              <p className="tabular-nums truncate text-[13px] text-[var(--text-2)]">{subtitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close fullscreen preview"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-auto bg-[var(--bg)] p-4 sm:p-8">
            <img
              src={validUrl}
              alt={title}
              referrerPolicy="no-referrer"
              className="max-h-[74vh] w-auto rounded-[10px] object-contain"
            />
          </div>
        </>
      )}
    </dialog>
  );
}
