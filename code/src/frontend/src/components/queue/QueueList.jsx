import React, { useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Copy, ChevronRight } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { StatusBadge, fmtMoney, pct, relativeTime, duplicateOf } from '../invoice/shared';
import { shortReason } from '../invoice/Verdict';
import { CLASS_FILL } from './QueueOverview';

const CLASS_TEXT = {
  Authorised: 'text-cls-authorised',
  'Work not done': 'text-cls-wnd',
  Dispute: 'text-cls-dispute',
  'Need Review': 'text-cls-review',
};

function ConfMeter({ value }) {
  if (value === null) return <span className="text-2xs text-ink-3">—</span>;
  const tone = value >= 0.85 ? 'bg-ok' : value >= 0.6 ? 'bg-warn' : 'bg-danger';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-1 w-10 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      <span className={`w-8 text-right text-xs font-semibold tabular ${value < 0.6 ? 'text-danger' : 'text-ink'}`}>{pct(value)}</span>
    </span>
  );
}

function Row({ r, selected, hasSelection, onSelect, onOpen, onKeyNav, index }) {
  const c = r.c;
  const dup = duplicateOf(c);
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index, 8) * 0.03, ease: EASE_OUT }}
      role="option"
      aria-selected={selected}
    >
      <button
        type="button"
        data-case={r.id}
        tabIndex={selected || (!hasSelection && index === 0) ? 0 : -1}
        onClick={() => onSelect(r.id)}
        onDoubleClick={() => onOpen(r.id)}
        onKeyDown={onKeyNav}
        className="group relative grid w-full grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3 pl-5 pr-3 text-left focus-ring"
      >
        {selected && (
          <motion.span
            layoutId="queue-selected"
            className="absolute inset-0 rounded-lg bg-surface shadow-raised ring-1 ring-line"
            transition={{ type: 'spring', stiffness: 520, damping: 40 }}
            aria-hidden="true"
          />
        )}
        <span className={`absolute inset-y-2.5 left-1.5 w-[3px] rounded-full ${CLASS_FILL[c.classification] || 'bg-ink-3'}`} aria-hidden="true" />

        {/* line 1: invoice and vendor | amount */}
        <span className="relative flex min-w-0 items-baseline gap-2">
          {r.invoiceNumber ? (
            <span className="shrink-0 font-mono text-[13px] font-semibold text-ink">{r.invoiceNumber}</span>
          ) : (
            <span className="shrink-0 text-[13px] italic text-ink-3">Invoice no. unreadable</span>
          )}
          <span className="truncate text-[13px] text-ink-2">{r.vendor || <span className="italic text-ink-3">vendor unreadable</span>}</span>
        </span>
        <span className="relative text-right">
          {r.amount === null ? (
            <span className="inline-flex items-center gap-1 rounded border border-dashed border-warn/50 px-1.5 py-px text-2xs font-medium text-warn">
              Unreadable
            </span>
          ) : (
            <span className="text-sm font-semibold tabular text-ink">{fmtMoney(r.amount)}</span>
          )}
        </span>

        {/* line 2: case meta | confidence */}
        <span className="relative flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ink-3">
          <span className="font-mono text-ink-2">{r.id}</span>
          {r.workOrder && <span className="font-mono">{r.workOrder}</span>}
          <span aria-hidden="true">·</span>
          <span className={`font-semibold ${CLASS_TEXT[c.classification] || 'text-ink'}`}>{c.classification}</span>
          <StatusBadge value={c.status} />
          {r.created && <span title={new Date(r.created).toLocaleString()}>{relativeTime(r.created)}</span>}
          {dup.length > 0 && (
            <span className="inline-flex items-center gap-1 text-warn">
              <Copy className="h-3 w-3" aria-hidden="true" /> duplicate of {dup[0]}
            </span>
          )}
        </span>
        <span className="relative flex items-center justify-end">
          <ConfMeter value={r.confidence} />
        </span>

        {/* line 3: the top reason */}
        <span className="relative col-span-2 line-clamp-1 pr-6 text-xs text-ink-2">{shortReason(c)}</span>
        <ChevronRight
          className={`absolute bottom-3 right-3 h-3.5 w-3.5 transition-all ${selected ? 'translate-x-0 text-accent' : '-translate-x-1 text-ink-3/0 group-hover:translate-x-0 group-hover:text-ink-3'}`}
          aria-hidden="true"
        />
      </button>
    </motion.li>
  );
}

// Grouped queue. ↑/↓ moves the selection, Home/End jump, Enter opens the workbench.
export function QueueList({ groups, selectedId, onSelect, onOpen }) {
  const ref = useRef(null);
  const flat = groups.flatMap((g) => g.rows);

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

  let index = 0;
  return (
    <div ref={ref} className="space-y-6">
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`grp-${g.id}`}>
          <header className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-ink/80 pb-1.5">
            <h3 id={`grp-${g.id}`} className="text-[13px] font-semibold tracking-tight text-ink">
              {g.label} <span className="ml-1 font-normal tabular text-ink-3">{g.rows.length}</span>
            </h3>
            <span className="hidden truncate text-2xs text-ink-3 sm:block">{g.hint}</span>
          </header>
          <ul role="listbox" aria-label={g.label} className="divide-y divide-line/70">
            <AnimatePresence initial={false}>
              {g.rows.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  index={index++}
                  hasSelection={flat.some((x) => x.id === selectedId)}
                  selected={r.id === selectedId}
                  onSelect={onSelect}
                  onOpen={onOpen}
                  onKeyNav={onKeyNav}
                />
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ))}
    </div>
  );
}
