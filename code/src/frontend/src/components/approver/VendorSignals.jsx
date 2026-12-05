import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Info } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { ErrorBanner, Skeleton } from '../ui/States';
import { EASE_OUT } from '../ui/motion';

const LEVEL = {
  low: { text: 'text-ink-2', bar: 'bg-navy-300' },
  medium: { text: 'text-warn', bar: 'bg-warn' },
  high: { text: 'text-danger', bar: 'bg-danger' },
};

// Advisory vendor signals from /invoices/vendors/risk. Shown as context for a decision, never as a verdict.
export function VendorSignals({ refreshKey = 0, onCase }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await invoiceApi.vendorRisk());
    } catch (e) {
      setError(e.message || 'Vendor signals could not be loaded.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const vendors = data?.vendors || [];

  return (
    <div>
      <p className="flex items-start gap-1.5 rounded-md bg-subtle px-3 py-2 text-2xs leading-relaxed text-ink-2">
        <Info className="mt-px h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden="true" />
        {data?.note || 'Advisory. Signals never change a decision; the rules do.'}
      </p>

      {error ? (
        <div className="mt-3">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      ) : !data ? (
        <div className="mt-4 space-y-3" aria-busy="true" aria-label="Loading vendor signals">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : !vendors.length ? (
        <p className="mt-4 text-xs text-ink-3">No vendor activity yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-dotted divide-line-strong border-t border-ink/70">
          {vendors.map((v) => {
            const score = Math.max(0, Math.min(100, Number(v.score) || 0));
            const tone = LEVEL[v.level] || LEVEL.low;
            const signals = v.signals || [];
            const isOpen = !!open[v.vendor_id];
            return (
              <li key={v.vendor_id} className="py-3">
                <button
                  type="button"
                  disabled={!signals.length}
                  aria-expanded={signals.length ? isOpen : undefined}
                  onClick={() => setOpen((p) => ({ ...p, [v.vendor_id]: !p[v.vendor_id] }))}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded text-left focus-ring disabled:cursor-default"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-ink">{v.name || v.vendor_id}</span>
                    <span className="font-mono text-2xs text-ink-3">
                      {v.vendor_id} · {v.cases ?? 0} case{v.cases === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-2xs">
                    <span className={`font-medium ${tone.text}`}>{v.level || 'low'} signal</span>
                    {signals.length > 0 && (
                      <ChevronDown className={`h-3.5 w-3.5 text-ink-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    )}
                  </span>
                  <span className="col-span-2 flex items-center gap-2">
                    <span className="h-1 flex-1 rounded-full bg-subtle" aria-hidden="true">
                      <motion.span
                        className={`block h-full rounded-full ${tone.bar}`}
                        initial={{ width: 0 }}
                        animate={{ width: `${score}%` }}
                        transition={{ duration: 0.6, ease: EASE_OUT }}
                      />
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-right text-2xs tabular text-ink-3">
                      weight {score}/100 · {signals.length} signal{signals.length === 1 ? '' : 's'}
                    </span>
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                      className="overflow-hidden"
                    >
                      {signals.map((s, i) => (
                        <li key={s.id || i} className="mt-2.5 border-l-2 border-line-strong pl-3 text-xs">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-medium text-ink">{s.label || s.id}</span>
                            <span className="font-mono text-2xs text-ink-3">+{s.weight}</span>
                          </div>
                          {s.detail && <p className="mt-0.5 text-ink-2">{s.detail}</p>}
                          {(s.case_ids || []).length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {s.case_ids.map((id) => (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => onCase(id)}
                                  className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs font-medium text-accent hover:bg-accent-soft focus-ring"
                                >
                                  {id}
                                </button>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
