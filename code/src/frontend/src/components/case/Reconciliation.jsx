import React from 'react';
import { motion } from 'framer-motion';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney } from '../invoice/shared';
import { SERVICE_LABEL } from './caseEvidence';

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function Bar({ value, max, className, delay = 0, label }) {
  const w = max > 0 ? Math.max(value > 0 ? 1.5 : 0, (value / max) * 100) : 0;
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-subtle" role="img" aria-label={label}>
      <motion.div
        className={`absolute inset-y-0 left-0 rounded-full ${className}`}
        initial={{ width: 0 }}
        animate={{ width: `${w}%` }}
        transition={{ duration: 0.7, delay, ease: EASE_OUT }}
      />
    </div>
  );
}

// Invoice total against the work order's authorised amount and the approval limit — all from the case.
export function AmountVsBudget({ c, currency = 'USD', onLocate }) {
  const billed = num(c.invoice?.fields?.total?.value);
  const budget = num(c.work_order?.fields?.authorized_total?.value);
  const limit = num(c.linked?.approval?.max);
  const supported = num(c.investigation?.supported_amount);
  const rows = [
    billed !== null && {
      id: 'billed',
      label: 'Invoice total',
      value: billed,
      bar: billed > (budget ?? Infinity) ? 'bg-danger' : 'bg-accent',
      locate: { doc: 'invoice', field: 'total' },
    },
    budget !== null && {
      id: 'budget',
      label: 'Work order authorised',
      value: budget,
      bar: 'bg-secondary',
      locate: { doc: 'work_order', field: 'authorized_total' },
    },
    supported !== null && {
      id: 'supported',
      label: 'Review agent: supported',
      value: supported,
      bar: 'bg-navy-400',
    },
  ].filter(Boolean);

  if (!rows.length) {
    return <p className="text-xs text-ink-3">No invoice total or work-order budget could be read from the documents.</p>;
  }
  const max = Math.max(...rows.map((r) => r.value), limit ?? 0) * 1.06;
  const delta = billed !== null && budget !== null ? billed - budget : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
        {delta !== null ? (
          <>
            <span className={`text-2xl font-semibold tracking-tight tabular ${delta > 0 ? 'text-danger' : 'text-ink'}`}>
              {delta === 0 ? 'On budget' : `${fmtMoney(Math.abs(delta), currency)} ${delta > 0 ? 'over' : 'under'}`}
            </span>
            <span className="text-xs text-ink-3">{delta === 0 ? 'invoice equals the authorised amount' : 'the work-order authorised amount'}</span>
          </>
        ) : (
          <span className="text-xs text-ink-3">{billed === null ? 'The invoice total could not be read.' : 'No authorised amount on the work order.'}</span>
        )}
      </div>
      <div className="relative space-y-2.5">
        {rows.map((r, i) => (
          <div key={r.id} className="grid grid-cols-[9.5rem_1fr_auto] items-center gap-3">
            {r.locate && onLocate ? (
              <button
                type="button"
                onClick={() => onLocate(r.locate)}
                className="truncate text-left text-xs text-ink-2 underline decoration-line-strong decoration-dotted underline-offset-4 hover:text-accent hover:decoration-accent focus-ring rounded"
              >
                {r.label}
              </button>
            ) : (
              <span className="truncate text-xs text-ink-2">{r.label}</span>
            )}
            <Bar value={r.value} max={max} className={r.bar} delay={i * 0.08} label={`${r.label} ${fmtMoney(r.value, currency)}`} />
            <span className="w-24 text-right text-xs font-semibold tabular text-ink">{fmtMoney(r.value, currency)}</span>
          </div>
        ))}
        {limit !== null && (
          <div className="pointer-events-none absolute inset-y-[-6px] left-[10.25rem] right-[6.75rem]" aria-hidden="true">
            <span
              title={`Approval limit ${fmtMoney(limit, currency)}`}
              className="pointer-events-auto absolute inset-y-0 w-px border-l border-dashed border-ink-3/70"
              style={{ left: `${(limit / max) * 100}%` }}
            />
          </div>
        )}
      </div>
      {limit !== null && (
        <p className="mt-3 flex items-center gap-1.5 text-2xs text-ink-3">
          <span className="inline-block h-3 w-px border-l border-dashed border-ink-3" aria-hidden="true" />
          Approval limit {fmtMoney(limit, currency)}
          {c.linked?.approval?.role ? ` · ${c.linked.approval.role}` : ''}
        </p>
      )}
    </div>
  );
}

const completedQty = (v) => (v && typeof v === 'object' ? num(v.qty) : num(v));

// Requested (work order) vs completed (technician notes) vs billed (invoice), per service.
export function QuantityComparison({ c }) {
  const qty = c.notes_analysis?.quantities || {};
  const rows = Object.entries(qty).map(([k, v]) => ({
    id: k,
    label: SERVICE_LABEL[k] || k.replace(/_/g, ' '),
    requested: num(v?.requested),
    completed: completedQty(v?.completed),
    action: v?.completed && typeof v.completed === 'object' ? v.completed.action : null,
    billed: num(v?.billed),
  }));
  if (!rows.length) return <p className="text-xs text-ink-3">No service quantities were read from the completion notes.</p>;
  const max = Math.max(1, ...rows.flatMap((r) => [r.requested, r.completed, r.billed].filter((x) => x !== null)));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3">
        <Legend className="bg-navy-300" label="Requested · work order" />
        <Legend className="bg-secondary" label="Completed · technician notes" />
        <Legend className="bg-accent" label="Billed · invoice" />
      </div>
      <div className="space-y-4">
        {rows.map((r, i) => {
          const overBilled = r.billed !== null && r.completed !== null && r.billed > r.completed;
          const short = r.requested !== null && r.completed !== null && r.completed < r.requested;
          return (
            <div key={r.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-ink">{r.label}</span>
                {r.requested === null && r.completed === null && r.billed === null ? (
                  <span className="text-2xs text-ink-3">Not stated</span>
                ) : overBilled ? (
                  <span className="text-2xs font-semibold text-danger">Billed more than completed</span>
                ) : short ? (
                  <span className="text-2xs font-medium text-warn">
                    {r.completed} of {r.requested} completed
                  </span>
                ) : (
                  <span className="text-2xs text-ok">Quantities agree</span>
                )}
              </div>
              <div className="space-y-1">
                {[
                  ['requested', 'bg-navy-300', 'Requested'],
                  ['completed', 'bg-secondary', 'Completed'],
                  ['billed', overBilled ? 'bg-danger' : 'bg-accent', 'Billed'],
                ].map(([k, cls, lab], j) => (
                  <div key={k} className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-2">
                    <span className="text-2xs text-ink-3">{lab}</span>
                    {r[k] === null ? (
                      <span className="text-2xs italic text-ink-3">not stated</span>
                    ) : (
                      <Bar value={r[k]} max={max} className={cls} delay={i * 0.1 + j * 0.05} label={`${lab} ${r[k]}`} />
                    )}
                    <span className="text-right text-xs font-semibold tabular text-ink">{r[k] ?? '—'}</span>
                  </div>
                ))}
              </div>
              {r.action && (
                <p className="mt-1 text-2xs text-ink-3">
                  Notes say: {r.completed} {r.action}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {c.notes_analysis?.rationale && (
        <p className="mt-4 border-t border-line pt-2.5 text-2xs leading-relaxed text-ink-3">
          {c.notes_analysis.rationale} <span className="font-mono">({c.notes_analysis.method})</span>
        </p>
      )}
    </div>
  );
}

function Legend({ className, label }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${className}`} aria-hidden="true" />
      {label}
    </span>
  );
}

// Checks at a glance: passed / review / failed as one stacked bar. Opens the Checks tab.
export function ChecksGlance({ checks = [], onOpen }) {
  const n = { PASS: 0, REVIEW: 0, FAIL: 0 };
  checks.forEach((k) => (n[k.status] = (n[k.status] || 0) + 1));
  const total = checks.length;
  if (!total) return null;
  const seg = [
    ['PASS', 'bg-ok', 'passed'],
    ['REVIEW', 'bg-warn', 'need review'],
    ['FAIL', 'bg-danger', 'failed'],
  ];
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <span className="text-2xl font-semibold tracking-tight tabular text-ink">{n.PASS}</span>
          <span className="text-sm text-ink-3"> of {total} checks passed</span>
        </div>
        {onOpen && (
          <button type="button" onClick={onOpen} className="rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring">
            All checks →
          </button>
        )}
      </div>
      <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${n.PASS} passed, ${n.REVIEW} need review, ${n.FAIL} failed`}>
        {seg.map(([k, cls], i) =>
          n[k] ? (
            <motion.span
              key={k}
              className={`${cls} first:rounded-l-full last:rounded-r-full`}
              initial={{ width: 0 }}
              animate={{ width: `${(n[k] / total) * 100}%` }}
              transition={{ duration: 0.7, delay: 0.1 + i * 0.08, ease: EASE_OUT }}
            />
          ) : null,
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-3">
        {seg.map(([k, cls, label]) => (
          <Legend key={k} className={cls} label={`${n[k]} ${label}`} />
        ))}
      </div>
    </div>
  );
}
