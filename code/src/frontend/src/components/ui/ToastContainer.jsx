import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { EASE_OUT } from './motion';

const TYPES = {
  success: { icon: CheckCircle2, tone: 'text-ok', bar: 'bg-ok' },
  warning: { icon: AlertTriangle, tone: 'text-warn', bar: 'bg-warn' },
  error: { icon: AlertTriangle, tone: 'text-danger', bar: 'bg-danger' },
  info: { icon: Info, tone: 'text-info', bar: 'bg-info' },
};

// Top-right stack (below the top bar) so toasts never cover the Ask AI launcher.
export function ToastContainer() {
  const { toasts, dismissToast } = useApp();

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 top-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 md:top-[4.75rem]"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const cfg = TYPES[t.type] || TYPES.info;
          const Icon = cfg.icon;
          return (
            <motion.div
              key={t.id}
              layout
              role="status"
              initial={{ opacity: 0, x: 24, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1, transition: { duration: 0.24, ease: EASE_OUT } }}
              exit={{ opacity: 0, x: 24, transition: { duration: 0.16, ease: 'easeIn' } }}
              className="pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-lg border border-line bg-surface py-3 pl-4 pr-3 text-sm text-ink shadow-pop"
            >
              <span className={`absolute inset-y-0 left-0 w-1 ${cfg.bar}`} aria-hidden="true" />
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cfg.tone}`} aria-hidden="true" />
              <span className="flex-1 leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="-mr-0.5 rounded p-0.5 text-ink-3 transition-colors hover:bg-subtle hover:text-ink focus-ring"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
