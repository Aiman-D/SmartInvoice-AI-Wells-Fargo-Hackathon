import React from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

const ICONS = {
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-ok" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />,
  error: <AlertTriangle className="h-4 w-4 shrink-0 text-danger" />,
  info: <Info className="h-4 w-4 shrink-0 text-info" />,
};

export function ToastContainer() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-ink shadow-pop"
        >
          {ICONS[t.type] || ICONS.info}
          <span className="flex-1">{t.message}</span>
          <button onClick={() => dismissToast(t.id)} aria-label="Dismiss" className="text-ink-3 hover:text-ink">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
