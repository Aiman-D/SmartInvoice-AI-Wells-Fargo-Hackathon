import React, { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { backdrop, dialog } from './motion';

// Accessible dialog with animated enter/exit, Escape to close, body scroll lock and
// focus moved into the dialog on open (and restored on close).
export function Modal({ open, onClose, title, subtitle, children, maxWidth = 'max-w-lg', footer }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  // Depends on `open` only: callers often pass an inline onClose, and re-running this
  // effect on every render would steal focus from inputs inside the dialog.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    const previouslyFocused = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => panelRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div {...backdrop} className="fixed inset-0 bg-navy-950/50 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            {...dialog}
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            className={`relative z-10 flex max-h-[90vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop focus:outline-none`}
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-4">
              <div className="min-w-0">
                <h3 id={titleId} className="text-base font-semibold tracking-tight text-ink">
                  {title}
                </h3>
                {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="-mr-1.5 rounded-md p-1.5 text-ink-3 transition-colors hover:bg-subtle hover:text-ink focus-ring"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto px-6 py-5">{children}</div>
            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-subtle/60 px-6 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
