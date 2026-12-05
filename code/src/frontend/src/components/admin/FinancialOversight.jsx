import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { EASE_OUT } from '../ui/motion';
import { CLASSES, fmtMoney, fmtDate } from '../invoice/shared';
import { finance, daily } from './adminModel';

const CLASS_FILL = {
  Authorised: 'bg-cls-authorised-dot',
  'Work not done': 'bg-cls-wnd-dot',
  Dispute: 'bg-cls-dispute-dot',
  'Need Review': 'bg-cls-review-dot',
};

// Day keys are local dates; parse at midday so no time zone shifts them.
const dayLabel = (k) => fmtDate(`${k}T12:00:00`);

function Eyebrow({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

function CaseLinks({ ids, onOpenCase }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onOpenCase(id)}
          className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-accent hover:bg-accent-soft focus-ring"
        >
          {id}
        </button>
      ))}
    </span>
  );
}

// Daily cases with the exception-route share; drawn only when the record spans two or more days.
function Trend({ d }) {
  const [hot, setHot] = useState(null);
  const max = Math.max(1, ...d.rows.map((r) => r.cases));
  return (
    <div>
      <div
        className="flex h-24 items-end gap-1"
        role="img"
        aria-label={d.rows.map((r) => `${r.day}: ${r.cases} cases, ${r.exceptions} exception route`).join('; ')}
      >
        {d.rows.map((r, i) => (
          <div key={r.day} className="flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHot(r)} onMouseLeave={() => setHot(null)}>
            <motion.div
              className="relative w-full overflow-hidden rounded-t-sm bg-navy-200"
              initial={{ height: 0 }}
              animate={{ height: `${(r.cases / max) * 100}%` }}
              transition={{ duration: 0.5, delay: i * 0.04, ease: EASE_OUT }}
            >
              <span className="absolute inset-x-0 bottom-0 bg-warn" style={{ height: `${(r.exceptions / r.cases) * 100}%` }} />
            </motion.div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 min-h-[1rem] text-2xs text-ink-3">
        {hot
          ? `${dayLabel(hot.day)} · ${hot.cases} cases · ${hot.exceptions} on the exception route`
          : `${dayLabel(d.rows[0].day)} – ${dayLabel(d.rows.at(-1).day)}`}
      </p>
    </div>
  );
}

// Money and outcomes across every case: classification, authorised versus held, readable exposure, and what was caught.
export function FinancialOversight({ cases, onNavigate, onOpenCase }) {
  const f = finance(cases);
  const d = daily(cases);
  const maxClass = Math.max(1, ...CLASSES.map((k) => f.byClass[k] || 0));
  const settled = f.authorised + f.held + f.rejected;

  return (
    <section
      aria-labelledby="finance-title"
      className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-0 lg:divide-x lg:divide-line"
    >
      <div className="lg:pr-8">
        <h2 id="finance-title" className="font-editorial text-[26px] leading-tight text-ink">
          Financial oversight
        </h2>
        <Eyebrow>
          <span className="mt-5 block">Readable exposure · open cases</span>
        </Eyebrow>
        <div className="mt-2 font-editorial text-[42px] leading-none tabular text-ink">{f.exposureCases ? fmtMoney(f.exposure) : '—'}</div>
        <p className="mt-2 text-xs text-ink-2">
          Across {f.exposureCases} of {f.held} held case{f.held === 1 ? '' : 's'}.
        </p>
        {f.unreadable.length > 0 && (
          <div className="mt-2 text-xs text-warn">
            {f.unreadable.length} amount{f.unreadable.length === 1 ? '' : 's'} unreadable, not included
            <CaseLinks ids={f.unreadable} onOpenCase={onOpenCase} />
          </div>
        )}
        <dl className="mt-4 space-y-2 border-t border-line pt-3 text-xs">
          <div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-3">Held above work-order budget</dt>
              <dd className={`font-medium tabular ${f.overBudget.n ? 'text-danger' : 'text-ink'}`}>
                {f.overBudget.n ? `${fmtMoney(f.overBudget.amount)} · ${f.overBudget.n}` : 'None'}
              </dd>
            </div>
            {f.overBudget.n > 0 && <CaseLinks ids={f.overBudget.ids} onOpenCase={onOpenCase} />}
          </div>
          <div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-3">Duplicate invoice files detected</dt>
              <dd className="font-medium tabular text-ink">{f.duplicates.length}</dd>
            </div>
            {f.duplicates.length > 0 && <CaseLinks ids={f.duplicates} onOpenCase={onOpenCase} />}
          </div>
        </dl>
      </div>

      <div className="lg:px-8">
        <Eyebrow>Classification · all {f.total} cases</Eyebrow>
        <ul className="mt-3 space-y-2.5">
          {CLASSES.map((k, i) => {
            const n = f.byClass[k] || 0;
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => onNavigate('invoice-exceptions')}
                  disabled={!n || k === 'Authorised'}
                  title={k === 'Authorised' ? undefined : 'Open the exception queue'}
                  className="grid w-full grid-cols-[6.5rem_minmax(0,1fr)_1.75rem] items-center gap-3 rounded text-left text-xs focus-ring enabled:hover:text-accent disabled:cursor-default"
                >
                  <span className="truncate text-ink-2">{k}</span>
                  <span className="h-2 rounded-full bg-subtle">
                    <motion.span
                      className={`block h-full rounded-full ${CLASS_FILL[k]}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${(n / maxClass) * 100}%` }}
                      transition={{ duration: 0.6, delay: i * 0.05, ease: EASE_OUT }}
                    />
                  </span>
                  <span className="text-right font-mono font-medium tabular text-ink">{n}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-6">
          <Eyebrow>Authorised versus held</Eyebrow>
          <div
            className="mt-2 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-subtle"
            role="img"
            aria-label={`${f.authorised} authorised, ${f.held} held, ${f.rejected} rejected`}
          >
            {settled > 0 &&
              [
                ['bg-ok', f.authorised],
                ['bg-warn', f.held],
                ['bg-danger', f.rejected],
              ]
                .filter(([, n]) => n)
                .map(([cls, n]) => <span key={cls} className={`h-full ${cls}`} style={{ flexGrow: n, flexBasis: 0 }} />)}
          </div>
          <p className="mt-1.5 text-2xs text-ink-2">
            <span className="font-mono text-ink">{f.authorised}</span> authorised · <span className="font-mono text-ink">{f.held}</span> held ·{' '}
            <span className="font-mono text-ink">{f.rejected}</span> rejected
          </p>
        </div>
      </div>

      <div className="lg:pl-8">
        <Eyebrow>Exception route</Eyebrow>
        <div className="mt-2 font-editorial text-[42px] leading-none tabular text-ink">
          {f.exceptionRate === null ? '—' : `${Math.round(f.exceptionRate * 100)}%`}
        </div>
        <p className="mt-2 text-xs text-ink-2">of all cases are currently on the exception route.</p>
        <div className="mt-5">
          <Eyebrow>Daily trend</Eyebrow>
          <div className="mt-3">
            {d.enough ? (
              <Trend d={d} />
            ) : (
              <p className="rounded-md border border-dashed border-line-strong px-3 py-4 text-xs text-ink-3">
                {d.rows.length
                  ? `All ${d.rows[0].cases} cases were created on ${dayLabel(d.rows[0].day)}. A trend appears once cases span two or more days.`
                  : 'No cases yet.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
