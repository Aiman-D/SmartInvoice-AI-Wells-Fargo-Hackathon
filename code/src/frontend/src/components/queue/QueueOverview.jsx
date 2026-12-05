import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { Tooltip } from '../ui/Tooltip';
import { EASE_OUT } from '../ui/motion';
import { CLASSES, fmtMoney, pct } from '../invoice/shared';
import { exposure } from './queueModel';

export const CLASS_FILL = {
  Authorised: 'bg-cls-authorised-dot',
  'Work not done': 'bg-cls-wnd-dot',
  Dispute: 'bg-cls-dispute-dot',
  'Need Review': 'bg-cls-review-dot',
};

function Eyebrow({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

// Classification distribution as one stacked bar; segments and legend filter the queue.
function ClassificationBar({ rows, cls, onCls }) {
  const counts = CLASSES.map((k) => ({ k, n: rows.filter((r) => r.c.classification === k).length }));
  const total = rows.length;
  return (
    <div>
      <Eyebrow>By classification</Eyebrow>
      <div className="mt-3 flex h-3 gap-[3px] overflow-hidden rounded-full" role="group" aria-label="Filter by classification">
        {counts
          .filter((x) => x.n)
          .map((x, i) => (
            <motion.button
              key={x.k}
              type="button"
              onClick={() => onCls(cls === x.k ? '' : x.k)}
              aria-pressed={cls === x.k}
              aria-label={`${x.k}: ${x.n} case${x.n === 1 ? '' : 's'}`}
              initial={{ flexGrow: 0 }}
              animate={{ flexGrow: x.n, opacity: cls && cls !== x.k ? 0.3 : 1 }}
              transition={{ duration: 0.6, delay: i * 0.06, ease: EASE_OUT }}
              style={{ flexBasis: 0 }}
              className={`h-full min-w-[6px] first:rounded-l-full last:rounded-r-full focus-ring ${CLASS_FILL[x.k]}`}
            />
          ))}
        {!total && <span className="h-full w-full rounded-full bg-subtle" />}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {counts.map((x) => (
          <li key={x.k}>
            <button
              type="button"
              disabled={!x.n}
              onClick={() => onCls(cls === x.k ? '' : x.k)}
              aria-pressed={cls === x.k}
              className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs transition-colors focus-ring disabled:cursor-default ${
                cls === x.k ? 'bg-accent-soft text-accent-ink' : x.n ? 'text-ink-2 hover:bg-subtle' : 'text-ink-3/70'
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${CLASS_FILL[x.k]} ${x.n ? '' : 'opacity-40'}`} aria-hidden="true" />
              <span className="flex-1 truncate">{x.k}</span>
              <span className="font-semibold tabular text-ink">{x.n}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One marker per case along 0–100% confidence; markers stack where cases share a value.
function ConfidenceStrip({ rows, selectedId, onSelect }) {
  const placed = useMemo(() => {
    const buckets = {};
    return rows
      .filter((r) => r.confidence !== null)
      .sort((a, b) => a.confidence - b.confidence)
      .map((r) => {
        const b = Math.round(r.confidence * 40);
        const level = (buckets[b] = (buckets[b] ?? -1) + 1);
        return { r, level };
      });
  }, [rows]);
  const maxLevel = Math.max(0, ...placed.map((p) => p.level));
  const height = 28 + maxLevel * 14;
  const noConf = rows.length - placed.length;

  return (
    <div>
      <Eyebrow>Confidence · one mark per case</Eyebrow>
      <div className="relative mt-3" style={{ height }}>
        {/* low-confidence band (below 60%), the same band the confidence meters use */}
        <span className="absolute inset-y-0 left-0 w-[60%] rounded-l-md bg-danger/[0.05]" aria-hidden="true" />
        <span className="absolute inset-x-0 bottom-0 h-px bg-line-strong" aria-hidden="true" />
        {placed.map(({ r, level }, i) => {
          const sel = r.id === selectedId;
          return (
            <span
              key={r.id}
              className={`absolute -translate-x-1/2 ${sel ? 'z-10' : ''}`}
              style={{ left: `${Math.min(98, Math.max(2, r.confidence * 100))}%`, bottom: 6 + level * 14 }}
            >
              <Tooltip content={`${r.id} · ${r.c.classification} · ${pct(r.confidence)}`}>
                <motion.button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  aria-label={`Select ${r.id}, ${r.c.classification}, ${pct(r.confidence)} confidence`}
                  aria-pressed={sel}
                  data-case={r.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0, scale: sel ? 1.35 : 1 }}
                  transition={{ duration: 0.35, delay: i * 0.03, ease: EASE_OUT }}
                  className={`block h-3 w-3 rounded-full ring-2 focus-ring ${CLASS_FILL[r.c.classification] || 'bg-ink-3'} ${
                    sel ? 'ring-navy-900' : 'ring-surface hover:ring-accent/50'
                  }`}
                />
              </Tooltip>
            </span>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs tabular text-ink-3">
        <span>0%</span>
        <span className="text-danger/80">low · under 60%</span>
        <span>100%</span>
      </div>
      {noConf > 0 && <p className="mt-1 text-2xs text-ink-3">{noConf} case(s) without a confidence value.</p>}
    </div>
  );
}

// Money that is actually readable in the open cases, with the unreadable count stated plainly.
function Exposure({ rows }) {
  const e = exposure(rows);
  const pending = rows.filter((r) => r.c.status === 'pending_approval').length;
  return (
    <div>
      <Eyebrow>Readable exposure</Eyebrow>
      <div className="mt-2 text-[30px] font-semibold leading-none tracking-[-0.02em] tabular text-ink">{e.readable ? fmtMoney(e.total) : '—'}</div>
      <p className="mt-2 text-xs leading-relaxed text-ink-2">
        {e.readable ? (
          <>
            Across <span className="font-semibold text-ink">{e.readable}</span> of {rows.length} open case{rows.length === 1 ? '' : 's'}.
          </>
        ) : (
          'No invoice total could be read in the open cases.'
        )}
        {e.unreadable > 0 && (
          <span className="mt-1 flex items-center gap-1.5 text-warn">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
            {e.unreadable} amount{e.unreadable === 1 ? '' : 's'} unreadable — not included
          </span>
        )}
      </p>
      <dl className="mt-3 space-y-1 border-t border-line pt-2.5 text-xs">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-3">Billed above work-order budget</dt>
          <dd className={`font-medium tabular ${e.overCount ? 'text-danger' : 'text-ink'}`}>
            {e.compared ? (e.overCount ? `${fmtMoney(e.overAmount)} · ${e.overCount}` : 'None') : '—'}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-3">Awaiting approval</dt>
          <dd className="font-medium tabular text-ink">{pending}</dd>
        </div>
      </dl>
    </div>
  );
}

export function QueueOverview({ rows, cls, onCls, selectedId, onSelect }) {
  const [expanded, setExpanded] = useState(false);
  const e = exposure(rows);
  return (
    <>
      {/* phones: one-line summary; the full overview opens on demand */}
      <div className="border-y border-line py-3 md:hidden">
        <button
          type="button"
          onClick={() => setExpanded((x) => !x)}
          aria-expanded={expanded}
          aria-controls="queue-overview"
          className="flex w-full items-center gap-3 rounded text-left focus-ring"
        >
          <span className="flex h-2 flex-1 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
            {CLASSES.map((k) => {
              const n = rows.filter((r) => r.c.classification === k).length;
              return n ? <span key={k} className={CLASS_FILL[k]} style={{ flexGrow: n, flexBasis: 0 }} /> : null;
            })}
          </span>
          <span className="shrink-0 text-xs text-ink-2">
            <span className="font-semibold tabular text-ink">{e.readable ? fmtMoney(e.total) : '—'}</span> readable
            {e.unreadable > 0 && <span className="text-warn"> · {e.unreadable} unreadable</span>}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-ink-3 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </div>
      <section
        id="queue-overview"
        aria-label="Queue overview"
        className={`${expanded ? 'grid' : 'hidden'} border-b border-line md:grid md:border-t md:grid-cols-2 lg:grid-cols-[1.1fr_1.3fr_0.9fr] lg:divide-x lg:divide-line`}
      >
        <div className="py-5 md:pr-8">
          <ClassificationBar rows={rows} cls={cls} onCls={onCls} />
        </div>
        <div className="border-t border-line py-5 md:border-t-0 md:pl-8 lg:px-8">
          <ConfidenceStrip rows={rows} selectedId={selectedId} onSelect={onSelect} />
        </div>
        <div className="border-t border-line py-5 md:col-span-2 lg:col-span-1 lg:border-t-0 lg:pl-8">
          <Exposure rows={rows} />
        </div>
      </section>
    </>
  );
}
