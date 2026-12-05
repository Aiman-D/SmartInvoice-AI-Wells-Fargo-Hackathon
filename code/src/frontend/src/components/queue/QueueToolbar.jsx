import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X, ArrowDownUp } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CLASSES, STATUS_LABEL } from '../invoice/shared';
import { SORTS } from './queueModel';

// Search, classification, status and sort, with the active filters shown as removable chips.
export function QueueToolbar({ q, onQ, cls, onCls, status, onStatus, sort, onSort, counts, shown, total }) {
  const chips = [
    q && { key: 'q', label: `“${q}”`, clear: () => onQ('') },
    cls && { key: 'cls', label: cls, clear: () => onCls('') },
    status && { key: 'status', label: STATUS_LABEL[status] || status, clear: () => onStatus('') },
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[14rem] flex-1 sm:max-w-sm">
          <span className="sr-only">Search by invoice number or vendor</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => onQ(e.target.value)}
            placeholder="Search invoice number, vendor or case"
            className="h-9 w-full rounded-md border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          />
        </label>
        <SegmentedControl
          ariaLabel="Status"
          value={status}
          onChange={onStatus}
          options={[
            { value: '', label: 'All open', count: counts.all },
            { value: 'pending_approval', label: 'Pending approval', count: counts.pending_approval },
            { value: 'exception', label: 'Exception', count: counts.exception },
          ]}
        />
        <label className="flex items-center gap-1.5">
          <span className="sr-only">Classification</span>
          <select
            value={cls}
            onChange={(e) => onCls(e.target.value)}
            className="h-9 rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <option value="">All classifications</option>
            {CLASSES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-3">
          <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Sort</span>
          <select
            value={sort}
            onChange={(e) => onSort(e.target.value)}
            className="h-9 rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            {Object.entries(SORTS).map(([k, s]) => (
              <option key={k} value={k}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex min-h-[1.75rem] flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-3" aria-live="polite">
          {chips.length ? `${shown} of ${total} open cases` : `${total} open case${total === 1 ? '' : 's'}`}
        </span>
        <AnimatePresence initial={false}>
          {chips.map((chip) => (
            <motion.button
              key={chip.key}
              type="button"
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={chip.clear}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft py-0.5 pl-2.5 pr-1.5 text-accent-ink transition-colors hover:border-accent/60 focus-ring"
            >
              {chip.label}
              <X className="h-3 w-3" aria-hidden="true" />
            </motion.button>
          ))}
        </AnimatePresence>
        {chips.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onQ('');
              onCls('');
              onStatus('');
            }}
            className="rounded font-medium text-accent hover:text-accent-hover focus-ring"
          >
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}
