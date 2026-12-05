import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Lock, AlertOctagon, AlertTriangle, Check } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney, pct, relativeTime } from '../invoice/shared';

export const CLASS_DOT = {
  Authorised: 'bg-cls-authorised-dot',
  'Work not done': 'bg-cls-wnd-dot',
  Dispute: 'bg-cls-dispute-dot',
  'Need Review': 'bg-cls-review-dot',
};
const CLASS_TEXT = {
  Authorised: 'text-cls-authorised',
  'Work not done': 'text-cls-wnd',
  Dispute: 'text-cls-dispute',
  'Need Review': 'text-cls-review',
};

// Fine diagonal hatching marks rows the signed-in approver may not approve (maker-checker).
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(11,21,48,0.045) 0 1px, transparent 1px 7px)' };
const COLS = 'md:grid-cols-[1.5rem_minmax(0,1fr)_8.5rem_3.75rem_3.75rem_6.75rem]';

function Checks({ checks }) {
  if (!checks.fail && !checks.warn) {
    return (
      <span className="inline-flex items-center gap-1 text-2xs text-ink-3">
        <Check className="h-3 w-3 text-ok" aria-hidden="true" /> Clean
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-2xs font-medium tabular" aria-label={`${checks.fail} failed, ${checks.warn} to review`}>
      {checks.fail > 0 && (
        <span className="inline-flex items-center gap-0.5 text-danger">
          <AlertOctagon className="h-3 w-3" aria-hidden="true" />
          {checks.fail}
        </span>
      )}
      {checks.warn > 0 && (
        <span className="inline-flex items-center gap-0.5 text-warn">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          {checks.warn}
        </span>
      )}
    </span>
  );
}

function Amount({ r }) {
  return r.amount === null ? (
    <span className="inline-flex rounded border border-dashed border-warn/60 px-1.5 py-px font-sans text-2xs font-medium text-warn">Unreadable</span>
  ) : (
    <span className="font-mono text-[13px] font-medium tabular text-ink">{fmtMoney(r.amount, r.currency)}</span>
  );
}

function Row({ r, n, selected, tabbable, onSelect, onOpen, onKeyNav }) {
  const c = r.c;
  const blocked = r.elig.state === 'blocked';
  return (
    <li role="option" aria-selected={selected}>
      <button
        type="button"
        data-case={r.id}
        tabIndex={tabbable ? 0 : -1}
        onClick={() => onSelect(r.id)}
        onDoubleClick={() => onOpen(r.id)}
        onKeyDown={onKeyNav}
        className={`group relative grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-3 text-left focus-ring ${COLS}`}
      >
        {blocked && <span className="absolute inset-0" style={HATCH} aria-hidden="true" />}
        {selected && (
          <motion.span
            layoutId="ledger-selected"
            className="absolute inset-0 bg-surface shadow-raised ring-1 ring-line"
            transition={{ type: 'spring', stiffness: 520, damping: 42 }}
            aria-hidden="true"
          >
            <span className="absolute inset-y-0 left-0 w-[3px] bg-accent" />
          </motion.span>
        )}

        <span className="relative hidden font-mono text-2xs tabular text-ink-3 md:block">{String(n).padStart(2, '0')}</span>

        <span className="relative min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            {blocked && <Lock className="h-3.5 w-3.5 shrink-0 text-ink-2" aria-label="Maker-checker: you cannot approve" />}
            <span className={`truncate text-[14px] font-medium ${r.vendor ? 'text-ink' : 'italic text-ink-3'}`}>{r.vendor || 'Vendor unreadable'}</span>
          </span>
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 font-mono text-2xs text-ink-3">
            <span className="text-ink-2">{r.id}</span>
            <span aria-hidden="true">·</span>
            <span className={r.invoiceNo ? '' : 'font-sans italic'}>{r.invoiceNo || 'invoice no. unreadable'}</span>
            {r.workOrder && (
              <>
                <span aria-hidden="true">·</span>
                <span>{r.workOrder}</span>
              </>
            )}
          </span>
          {/* phones: the columns fold into one line */}
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-2xs text-ink-3 md:hidden">
            <span className={`inline-flex items-center gap-1 font-semibold ${CLASS_TEXT[c.classification] || 'text-ink'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${CLASS_DOT[c.classification] || 'bg-ink-3'}`} aria-hidden="true" />
              {c.classification}
            </span>
            <span className={`tabular ${r.confidence !== null && r.confidence < 0.6 ? 'text-danger' : ''}`}>{pct(r.confidence)}</span>
            {r.since && <span>waiting {relativeTime(r.since).replace(' ago', '')}</span>}
            <Checks checks={r.checks} />
          </span>
          {blocked && (
            <span className="mt-1 inline-flex items-center rounded-sm bg-ink px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.08em] text-white">
              {r.elig.reason === 'prepared' ? 'You prepared it' : 'You overrode it'}
            </span>
          )}
        </span>

        {/* assessment: classification over confidence */}
        <span className="relative hidden min-w-0 md:block">
          <span className={`flex items-center gap-1.5 text-xs font-semibold ${CLASS_TEXT[c.classification] || 'text-ink'}`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${CLASS_DOT[c.classification] || 'bg-ink-3'}`} aria-hidden="true" />
            <span className="truncate">{c.classification}</span>
          </span>
          <span className="mt-1 flex items-center gap-2 pl-3.5">
            <span className={`font-mono text-2xs tabular ${r.confidence !== null && r.confidence < 0.6 ? 'text-danger' : 'text-ink-2'}`}>
              {pct(r.confidence)}
            </span>
            {r.confidence !== null && (
              <span className="block h-[3px] w-12 bg-line" aria-hidden="true">
                <span
                  className={`block h-full ${r.confidence < 0.6 ? 'bg-danger' : r.confidence < 0.85 ? 'bg-warn' : 'bg-ok'}`}
                  style={{ width: `${r.confidence * 100}%` }}
                />
              </span>
            )}
          </span>
        </span>

        <span className="relative hidden text-xs tabular text-ink-2 md:block" title={r.since ? new Date(r.since).toLocaleString() : ''}>
          {r.since ? relativeTime(r.since).replace(' ago', '') : '—'}
        </span>

        <span className="relative hidden md:block">
          <Checks checks={r.checks} />
        </span>

        <span className="relative row-span-2 self-start text-right md:row-span-1 md:self-center">
          <Amount r={r} />
        </span>
      </button>
    </li>
  );
}

// Ledger of open decisions in three sections. ↑/↓ moves, Home/End jump, Enter opens the workbench.
export function DecisionLedger({ groups, selectedId, onSelect, onOpen }) {
  const ref = useRef(null);
  const flat = groups.flatMap((g) => g.rows);
  const hasSel = flat.some((r) => r.id === selectedId);

  const onKeyNav = (e) => {
    const i = flat.findIndex((r) => r.id === selectedId);
    let next = null;
    if (e.key === 'ArrowDown') next = flat[Math.min(flat.length - 1, i + 1)];
    else if (e.key === 'ArrowUp') next = flat[Math.max(0, i - 1)];
    else if (e.key === 'Home') next = flat[0];
    else if (e.key === 'End') next = flat.at(-1);
    else if (e.key === 'Enter' && selectedId) {
      e.preventDefault();
      onOpen(selectedId);
      return;
    }
    if (next) {
      e.preventDefault();
      onSelect(next.id);
      requestAnimationFrame(() => ref.current?.querySelector(`[data-case="${next.id}"]`)?.focus());
    }
  };

  let n = 0;
  return (
    <div ref={ref}>
      {/* column heads */}
      <div
        className={`hidden gap-x-3 border-b-[3px] border-double border-ink/70 px-3 pb-2 text-2xs font-semibold uppercase tracking-[0.1em] text-ink-3 md:grid ${COLS}`}
      >
        <span>No.</span>
        <span>Vendor · case</span>
        <span>Assessment</span>
        <span>Waiting</span>
        <span>Checks</span>
        <span className="text-right">Amount</span>
      </div>

      {groups.map((g, gi) => (
        <motion.section
          key={g.id}
          aria-labelledby={`ledger-${g.id}`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: gi * 0.06, ease: EASE_OUT }}
          className="mt-5 first-of-type:mt-3"
        >
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-ink/70 px-3 pb-1.5">
            <span className="font-editorial text-base italic text-ink-3" aria-hidden="true">
              {g.numeral}.
            </span>
            <h3 id={`ledger-${g.id}`} className="font-editorial text-[19px] leading-tight text-ink">
              {g.label}
            </h3>
            <span className="font-mono text-xs tabular text-ink-3">{g.rows.length}</span>
            <span className="ml-auto hidden text-2xs text-ink-3 sm:block">{g.hint}</span>
          </header>
          {g.rows.length ? (
            <ul role="listbox" aria-label={g.label} className="divide-y divide-dotted divide-line-strong">
              {g.rows.map((r) => {
                n += 1;
                return (
                  <Row
                    key={r.id}
                    r={r}
                    n={n}
                    selected={r.id === selectedId}
                    tabbable={r.id === selectedId || (!hasSel && n === 1)}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onKeyNav={onKeyNav}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="px-3 py-3 font-editorial text-sm italic text-ink-3">Nothing in this section.</p>
          )}
        </motion.section>
      ))}
    </div>
  );
}
