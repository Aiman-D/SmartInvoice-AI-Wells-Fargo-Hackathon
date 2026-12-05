import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ThumbsUp, ThumbsDown, Gavel, ChevronUp, UserX, Lock, MessageSquare } from 'lucide-react';
import { Button } from '../ui/Button';
import { Tooltip } from '../ui/Tooltip';
import { EASE_OUT } from '../ui/motion';
import { CLASSES, STATUS_LABEL } from '../invoice/shared';

export const OPEN_STATUSES = ['pending_approval', 'exception'];
const OPEN = OPEN_STATUSES;

// Fixed decision dock for Approver / Admin. Same actions and rules as before:
// approve only when pending approval; reject; override with a required note.
// The server still enforces roles and maker-checker; this only explains them up front.
export function DecisionBar({ c, busy, note, onNote, overrideCls, onOverrideCls, onDecide, onAskVendor, makerChecker }) {
  const [expanded, setExpanded] = useState(false);
  const open = OPEN.includes(c.status);
  const statusText = open
    ? c.status === 'pending_approval'
      ? 'Awaiting approval'
      : 'Exception — decide or override'
    : `${STATUS_LABEL[c.status] || c.status} — no further decision possible`;

  const overrideRow = (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <label className="min-w-[12rem] flex-1">
        <span className="sr-only">Decision note</span>
        <input
          value={note}
          onChange={(e) => onNote(e.target.value)}
          placeholder="Note (required for override)"
          disabled={!open}
          className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50"
        />
      </label>
      <label className="flex shrink-0 items-center gap-2">
        <span className="text-2xs text-ink-3">Override to</span>
        <select
          value={overrideCls}
          onChange={(e) => onOverrideCls(e.target.value)}
          disabled={!open}
          className="h-9 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50"
        >
          {CLASSES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <Button size="md" variant="secondary" onClick={() => onDecide('override')} loading={busy} disabled={!open} className="shrink-0">
        <Gavel /> Override classification
      </Button>
    </div>
  );

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {c.status === 'exception' && (
        <Button size="md" variant="ghost" onClick={onAskVendor} loading={busy} className="shrink-0">
          <MessageSquare /> {c.vendor_asks?.length ? 'Ask again' : 'Ask the vendor'}
        </Button>
      )}
      <Button size="md" variant="danger" onClick={() => onDecide('reject')} loading={busy} disabled={!open} className="shrink-0">
        <ThumbsDown /> Reject
      </Button>
      <Tooltip content={c.status === 'pending_approval' ? 'Approve and submit the payment request to SAP' : 'Only a case pending approval can be approved'}>
        <span className="inline-flex">
          <Button size="md" onClick={() => onDecide('approve')} loading={busy} disabled={c.status !== 'pending_approval'} className="shrink-0">
            <ThumbsUp /> Approve and submit to SAP
          </Button>
        </span>
      </Tooltip>
    </div>
  );

  return (
    <div className="pointer-events-none sticky bottom-[4.5rem] z-30 mt-8 sm:bottom-4 sm:mr-[8.75rem]">
      <motion.div
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.2 }}
        role="region"
        aria-label="Reviewer decision"
        className="pointer-events-auto overflow-hidden rounded-xl border border-line bg-surface/95 shadow-pop backdrop-blur-md supports-[backdrop-filter]:bg-surface/85"
      >
        <div className="flex items-center gap-3 px-4 py-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${open ? 'bg-navy-900 text-white' : 'bg-subtle text-ink-3'}`}>
            {open ? <Gavel className="h-3.5 w-3.5" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">Reviewer decision</div>
            <div className="truncate text-xs font-medium text-ink">{statusText}</div>
          </div>
          {makerChecker && (
            <Tooltip content={makerChecker}>
              <span
                tabIndex={0}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-warn-soft px-2 py-1 text-2xs font-medium text-warn focus-ring"
              >
                <UserX className="h-3 w-3" aria-hidden="true" /> Maker-checker
              </span>
            </Tooltip>
          )}
          <div className="hidden lg:block">{actions}</div>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-white focus-ring lg:hidden"
          >
            Decide <ChevronUp className={`h-3.5 w-3.5 transition-transform ${expanded ? '' : 'rotate-180'}`} aria-hidden="true" />
          </button>
        </div>
        {open && <div className="hidden border-t border-line bg-subtle/40 px-4 py-2.5 lg:flex">{overrideRow}</div>}
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
              className="overflow-hidden border-t border-line lg:hidden"
            >
              <div className="space-y-3 p-3">
                {actions}
                {open && overrideRow}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
