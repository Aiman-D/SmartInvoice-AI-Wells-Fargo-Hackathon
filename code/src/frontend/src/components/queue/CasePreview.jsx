import React, { useEffect } from 'react';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, ArrowRight, AlertOctagon, AlertTriangle, Bot, Copy, X, Loader2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { EASE_OUT } from '../ui/motion';
import { VERDICT, issues } from '../invoice/Verdict';
import { VendorRiskChip } from '../invoice/VendorRisk';
import { StatusBadge, fmtMoney, pct, relativeTime, duplicateOf } from '../invoice/shared';
import { CLASS_INK } from '../case/CaseHeadline';
import { AmountVsBudget } from '../case/Reconciliation';
import { GROUPS } from './queueModel';

// What a person does next, from the case's own status and classification.
function nextAction(r) {
  const c = r.c;
  if (c.status === 'pending_approval') return 'An Approver or Admin approves or rejects it in the workbench. Nothing is paid until then.';
  return (VERDICT[c.classification] || VERDICT['Need Review']).next;
}

function Label({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

// Contextual preview of one queued case. List data renders at once; `detail` (fetched on selection)
// adds the fields the list does not carry: vendor risk and review-agent findings.
export function CasePreview({ r, detail, detailState, onOpen, onOpenCase, onClose }) {
  const c = detail || r.c;
  const ink = CLASS_INK[c.classification] || CLASS_INK['Need Review'];
  const v = VERDICT[c.classification] || VERDICT['Need Review'];
  const Icon = v.icon;
  const open = issues(c);
  const top = open.slice(0, 3);
  const dup = duplicateOf(c);
  const group = GROUPS.find((g) => g.id === r.group);
  const inv = detail?.investigation;

  return (
    <motion.article
      key={r.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
      aria-label={`Preview of ${r.id}`}
      className="flex flex-col"
    >
      {/* head */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-2xs text-ink-3">
          <span className="font-mono text-xs font-semibold text-ink-2">{r.id}</span>
          <StatusBadge value={c.status} />
          {r.created && <span>{relativeTime(r.created)}</span>}
          {detailState === 'loading' && (
            <span className="inline-flex items-center gap-1" aria-live="polite">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> loading details
            </span>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="-mr-1 -mt-1 rounded-md p-1.5 text-ink-3 hover:bg-subtle hover:text-ink focus-ring"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <h2 className={`mt-3 flex items-center gap-2.5 text-[30px] font-semibold leading-tight tracking-[-0.025em] ${ink.text}`}>
        <Icon className="h-7 w-7 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {c.classification}
      </h2>
      <div className="mt-1 text-sm text-ink-2">
        {r.invoiceNumber ? <span className="font-mono text-ink">{r.invoiceNumber}</span> : <span className="italic text-ink-3">Invoice number unreadable</span>}
        {' · '}
        {r.vendor || <span className="italic text-ink-3">vendor unreadable</span>}
        {r.workOrder && <span className="text-ink-3"> · {r.workOrder}</span>}
      </div>

      {/* facts */}
      <dl className="mt-5 grid grid-cols-2 divide-x divide-line border-y border-line">
        <div className="py-3 pr-4">
          <dt className="text-2xs uppercase tracking-[0.1em] text-ink-3">Invoice amount</dt>
          <dd className="mt-1 text-xl font-semibold tabular text-ink">
            {r.amount === null ? <span className="text-base font-medium text-warn">Unreadable</span> : fmtMoney(r.amount)}
          </dd>
        </div>
        <div className="py-3 pl-4">
          <dt className="text-2xs uppercase tracking-[0.1em] text-ink-3">Confidence</dt>
          <dd className="mt-1 flex items-center gap-2">
            <span className={`text-xl font-semibold tabular ${r.confidence !== null && r.confidence < 0.6 ? 'text-danger' : 'text-ink'}`}>
              {pct(r.confidence)}
            </span>
            {r.confidence !== null && (
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                <motion.span
                  className={`block h-full rounded-full ${r.confidence >= 0.85 ? 'bg-ok' : r.confidence >= 0.6 ? 'bg-warn' : 'bg-danger'}`}
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.round(r.confidence * 100)}%` }}
                  transition={{ duration: 0.6, ease: EASE_OUT }}
                />
              </span>
            )}
          </dd>
        </div>
      </dl>

      {/* amount vs work order */}
      <section className="mt-5">
        <Label>Against the work order</Label>
        <div className="mt-2.5">
          <AmountVsBudget c={c} />
        </div>
      </section>

      {/* discrepancies */}
      <section className="mt-6">
        <Label>{open.length ? `Key discrepancies · ${open.length}` : 'Discrepancies'}</Label>
        {top.length ? (
          <ol className="mt-2.5 space-y-2">
            {top.map((k) => {
              const fail = k.status === 'FAIL';
              const KIcon = fail ? AlertOctagon : AlertTriangle;
              return (
                <li key={k.id} className="flex gap-2.5">
                  <KIcon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${fail ? 'text-danger' : 'text-warn'}`} aria-label={k.status} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-ink">{k.name}</div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-ink-2">{k.reason}</p>
                  </div>
                </li>
              );
            })}
            {open.length > top.length && <li className="pl-6 text-2xs text-ink-3">+{open.length - top.length} more in the workbench</li>}
          </ol>
        ) : (
          <p className="mt-2 text-xs text-ink-3">All checks passed.</p>
        )}
        {dup.length > 0 && (
          <button
            type="button"
            onClick={() => onOpenCase(dup[0])}
            className="mt-3 inline-flex items-center gap-1.5 rounded text-xs font-medium text-warn hover:underline focus-ring"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Same invoice file as {dup[0]} — open it
          </button>
        )}
      </section>

      {/* details only the case endpoint returns */}
      {detail?.vendor_risk && (
        <section className="mt-5 flex items-center gap-2">
          <Label>Vendor</Label>
          <VendorRiskChip risk={detail.vendor_risk} />
        </section>
      )}
      {inv && (
        <section className="mt-5 rounded-xl bg-navy-gradient p-3.5 text-navy-100 ring-1 ring-navy-800">
          <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.12em] text-navy-300">
            <Bot className="h-3.5 w-3.5 text-[#5FD4CF]" aria-hidden="true" /> Review agent recommends
          </div>
          <div className="mt-1 text-sm font-semibold text-white">{inv.recommendation_label}</div>
          {inv.summary && <p className="mt-1 line-clamp-2 text-xs text-navy-200">{inv.summary}</p>}
        </section>
      )}
      {detailState === 'error' && <p className="mt-4 text-2xs text-ink-3">Extra case details could not be loaded; the preview shows the queue data.</p>}

      {/* next action + open */}
      <section className="mt-6 border-t border-ink/80 pt-4">
        <Label>Next action · {group?.label}</Label>
        <p className="mt-1.5 flex gap-2 text-sm leading-relaxed text-ink">
          <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          {nextAction(r)}
        </p>
        <Button size="lg" onClick={() => onOpen(r.id)} className="mt-4 w-full">
          Open in Workbench <ArrowUpRight />
        </Button>
        <p className="mt-2 text-center text-2xs text-ink-3">Decisions are made in the workbench · Enter opens the selected case</p>
      </section>
    </motion.article>
  );
}

// Mobile: the preview as a bottom sheet (drag down, tap outside or Escape to close).
export function PreviewSheet({ open, onClose, children }) {
  const reduce = useReducedMotion();
  const drag = useDragControls();
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Case preview">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-navy-950/40 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={reduce ? { opacity: 0 } : { y: '100%' }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 40 }}
            drag={reduce ? false : 'y'}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => (info.offset.y > 120 || info.velocity.y > 600) && onClose()}
            className="absolute inset-x-0 bottom-0 flex max-h-[88vh] flex-col rounded-t-2xl bg-canvas shadow-pop"
          >
            <div
              className="flex cursor-grab touch-none justify-center pb-2 pt-3 active:cursor-grabbing"
              onPointerDown={(e) => drag.start(e)}
              aria-hidden="true"
            >
              <span className="h-1 w-10 rounded-full bg-line-strong" />
            </div>
            <div className="overflow-y-auto overscroll-contain px-5 pb-6 pt-2">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
