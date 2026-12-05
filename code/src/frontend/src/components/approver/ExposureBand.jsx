import React from 'react';
import { motion } from 'framer-motion';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney } from '../invoice/shared';
import { exposureOf } from './approverModel';

function CaseChip({ r, selected, onSelect, children }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(r.id)}
      aria-pressed={selected}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-2xs transition-colors focus-ring ${
        selected ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3'
      }`}
    >
      <span className="font-mono font-medium">{r.id}</span>
      {children}
    </button>
  );
}

// Billed versus work-order budget for every open case with a readable total. Rows select the case in the ledger.
export function ExposureBand({ rows, selectedId, onSelect }) {
  const e = exposureOf(rows);
  const bars = [...e.readable].sort((a, b) => b.amount - a.amount);
  const max = Math.max(1, ...bars.map((r) => Math.max(r.amount, r.budget ?? 0))) * 1.06;
  const overTotal = e.over.reduce((s, r) => s + (r.amount - r.budget), 0);
  const currency = bars[0]?.currency || 'USD';

  return (
    <section aria-labelledby="exposure-title" className="grid gap-8 border-y border-line py-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-12">
      <div>
        <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3" id="exposure-title">
          Financial exposure · open decisions
        </div>
        <div className="mt-3 font-editorial text-[44px] leading-none tracking-[-0.01em] tabular text-ink">
          {e.readable.length ? fmtMoney(e.total, currency) : '—'}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-ink-2">
          Readable invoice totals across <span className="font-semibold text-ink">{e.readable.length}</span> of {rows.length} open case
          {rows.length === 1 ? '' : 's'}.
        </p>
        {e.unreadable.length > 0 && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-warn">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
            {e.unreadable.length} amount{e.unreadable.length === 1 ? '' : 's'} unreadable — not included
          </p>
        )}
        <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-xs">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-3">Billed above budget</dt>
            <dd className={`font-medium tabular ${e.over.length ? 'text-danger' : 'text-ink'}`}>
              {e.over.length ? `${fmtMoney(overTotal, currency)} · ${e.over.length}` : bars.some((r) => r.budget !== null) ? 'None' : '—'}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-3">No work-order budget</dt>
            <dd className="font-medium tabular text-ink">{e.noBudget.length}</dd>
          </div>
        </dl>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-accent" aria-hidden="true" /> Billed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-0.5 bg-secondary" aria-hidden="true" /> Work-order authorised
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-danger" aria-hidden="true" /> Over budget
          </span>
        </div>

        {bars.length ? (
          <ul className="mt-4 space-y-1" aria-label="Billed against budget, one bar per case">
            {bars.map((r, i) => {
              const sel = r.id === selectedId;
              const within = r.budget !== null ? Math.min(r.amount, r.budget) : r.amount;
              const over = r.budget !== null && r.amount > r.budget ? r.amount - r.budget : 0;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    aria-pressed={sel}
                    aria-label={`${r.id}: billed ${fmtMoney(r.amount, r.currency)}${r.budget !== null ? `, authorised ${fmtMoney(r.budget, r.currency)}` : ', no budget'}. Select in ledger`}
                    className={`grid w-full grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_5.5rem] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors focus-ring sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_6.5rem] ${
                      sel ? 'bg-surface shadow-raised ring-1 ring-line' : 'hover:bg-surface/70'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block font-mono text-2xs font-medium text-ink-2">{r.id}</span>
                      <span className="block truncate text-xs text-ink">{r.vendor || 'Vendor unreadable'}</span>
                    </span>
                    <span className="relative h-3 rounded-sm bg-subtle">
                      <motion.span
                        className="absolute inset-y-0 left-0 flex overflow-hidden rounded-sm"
                        initial={{ width: 0 }}
                        animate={{ width: `${(r.amount / max) * 100}%` }}
                        transition={{ duration: 0.7, delay: i * 0.05, ease: EASE_OUT }}
                      >
                        <span className={`h-full ${sel ? 'bg-accent' : 'bg-accent/80'}`} style={{ width: `${(within / r.amount) * 100}%` }} />
                        {over > 0 && <span className="h-full bg-danger" style={{ width: `${(over / r.amount) * 100}%` }} />}
                      </motion.span>
                      {r.budget !== null && (
                        <span className="absolute -inset-y-1.5 w-0.5 rounded bg-secondary" style={{ left: `${(r.budget / max) * 100}%` }} aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-right">
                      <span className="block font-mono text-xs font-medium tabular text-ink">{fmtMoney(r.amount, r.currency)}</span>
                      <span className={`block text-2xs tabular ${over > 0 ? 'text-danger' : 'text-ink-3'}`}>
                        {r.budget === null ? 'no budget' : over > 0 ? `+${fmtMoney(over, r.currency)}` : `of ${fmtMoney(r.budget, r.currency)}`}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-4 rounded-md border border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-3">
            No open case has a readable invoice total, so there is nothing to chart yet.
          </p>
        )}

        {(e.unreadable.length > 0 || e.noBudget.length > 0) && (
          <div className="mt-5 grid gap-4 border-t border-dotted border-line-strong pt-4 sm:grid-cols-2">
            {e.unreadable.length > 0 && (
              <div>
                <div className="text-2xs font-semibold uppercase tracking-[0.1em] text-warn">Amount unreadable · not charted</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {e.unreadable.map((r) => (
                    <CaseChip key={r.id} r={r} selected={r.id === selectedId} onSelect={onSelect}>
                      {r.budget !== null && <span className="text-ink-3">budget {fmtMoney(r.budget, r.currency)}</span>}
                    </CaseChip>
                  ))}
                </div>
              </div>
            )}
            {e.noBudget.length > 0 && (
              <div>
                <div className="text-2xs font-semibold uppercase tracking-[0.1em] text-ink-3">No work-order budget</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {e.noBudget.map((r) => (
                    <CaseChip key={r.id} r={r} selected={r.id === selectedId} onSelect={onSelect}>
                      <span className="text-ink-3">{fmtMoney(r.amount, r.currency)}</span>
                    </CaseChip>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
