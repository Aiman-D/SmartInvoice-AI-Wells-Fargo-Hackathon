import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, X, ArrowRightLeft } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { relativeTime } from '../invoice/shared';
import { outcomes, decisionEvents } from './approverModel';

function Eyebrow({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

// One proportion bar with a legend; hovering either side highlights the matching part.
function Proportion({ title, figure, parts, total }) {
  const [hot, setHot] = useState(null);
  const shown = parts.filter((p) => p.n > 0);
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Eyebrow>{title}</Eyebrow>
        <span className="font-editorial text-lg text-ink">{figure}</span>
      </div>
      <div
        className="mt-2.5 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-subtle"
        role="img"
        aria-label={`${title}: ${shown.map((p) => `${p.label} ${p.n}`).join(', ')}`}
      >
        {total > 0 &&
          shown.map((p, i) => (
            <motion.span
              key={p.id}
              title={`${p.label}: ${p.n} of ${total}`}
              onMouseEnter={() => setHot(p.id)}
              onMouseLeave={() => setHot(null)}
              className={`h-full ${p.fill}`}
              style={{ flexBasis: 0 }}
              initial={{ flexGrow: 0 }}
              animate={{ flexGrow: p.n, opacity: hot && hot !== p.id ? 0.3 : 1 }}
              transition={{ duration: 0.6, delay: i * 0.05, ease: EASE_OUT }}
            />
          ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs">
        {parts.map((p) => (
          <li
            key={p.id}
            onMouseEnter={() => setHot(p.id)}
            onMouseLeave={() => setHot(null)}
            className={`inline-flex items-center gap-1.5 ${p.n ? 'text-ink-2' : 'text-ink-3/70'} ${hot === p.id ? 'text-ink' : ''}`}
          >
            <span className={`h-2 w-2 rounded-full ${p.fill} ${p.n ? '' : 'opacity-40'}`} aria-hidden="true" />
            {p.label} <span className="font-mono font-medium tabular text-ink">{p.n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACTION = {
  approve: { label: 'Approved', Icon: Check, dot: 'bg-ok', text: 'text-ok' },
  reject: { label: 'Rejected', Icon: X, dot: 'bg-danger', text: 'text-danger' },
  override: { label: 'Overrode', Icon: ArrowRightLeft, dot: 'bg-accent', text: 'text-accent' },
};

const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

// Every recorded approve / reject / override, placed on a real time axis and listed newest first.
function Timeline({ events, onCase }) {
  const [all, setAll] = useState(false);
  const [hot, setHot] = useState(null);
  if (!events.length) {
    return (
      <p className="mt-3 rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-xs text-ink-3">
        No human decisions recorded yet. Approvals, rejections and overrides made in the workbench appear here.
      </p>
    );
  }
  const first = events.at(-1).ts;
  const last = events[0].ts;
  const span = last - first;
  const pos = (ts) => (span ? 3 + ((ts - first) / span) * 94 : 50);
  const list = all ? events : events.slice(0, 6);

  return (
    <div>
      {/* time axis */}
      <div className="relative mt-4 h-10" aria-hidden="true">
        <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
        {events.map((ev, i) => {
          const a = ACTION[ev.action];
          return (
            <motion.button
              key={ev.key}
              type="button"
              tabIndex={-1}
              title={`${a.label} ${ev.caseId} · ${ev.actor} · ${new Date(ev.ts).toLocaleString()}`}
              onMouseEnter={() => setHot(ev.key)}
              onMouseLeave={() => setHot(null)}
              onClick={() => onCase(ev.caseId, ev.open)}
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: 1, scale: hot === ev.key ? 1.5 : 1 }}
              transition={{ duration: 0.3, delay: i * 0.03, ease: EASE_OUT }}
              className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-canvas ${a.dot}`}
              style={{ left: `${pos(ev.ts)}%` }}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-2xs tabular text-ink-3">
        <span>
          {day(first)} {clock(first)}
        </span>
        {span > 0 && (
          <span>
            {day(last)} {clock(last)}
          </span>
        )}
      </div>

      <ol className="mt-4 divide-y divide-dotted divide-line-strong border-t border-ink/70">
        {list.map((ev) => {
          const a = ACTION[ev.action];
          return (
            <li
              key={ev.key}
              onMouseEnter={() => setHot(ev.key)}
              onMouseLeave={() => setHot(null)}
              className={`grid grid-cols-[3.75rem_minmax(0,1fr)] gap-3 py-2.5 transition-colors sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] ${hot === ev.key ? 'bg-surface/80' : ''}`}
            >
              <span className="text-2xs leading-tight tabular text-ink-3" title={new Date(ev.ts).toLocaleString()}>
                <span className="block font-mono text-xs text-ink-2">{clock(ev.ts)}</span>
                {relativeTime(ev.ts)}
              </span>
              <span className="min-w-0 text-xs leading-relaxed text-ink-2">
                <span className={`inline-flex items-center gap-1 font-semibold ${a.text}`}>
                  <a.Icon className="h-3 w-3" aria-hidden="true" />
                  {a.label}
                </span>{' '}
                <button
                  type="button"
                  onClick={() => onCase(ev.caseId, ev.open)}
                  className="rounded font-mono font-medium text-ink hover:text-accent hover:underline focus-ring"
                >
                  {ev.caseId}
                </button>
                {ev.from && ev.to && (
                  <span className="text-ink-3">
                    {' '}
                    · {ev.from} → {ev.to}
                  </span>
                )}
                <span className="block truncate text-ink-3">
                  by <span className="text-ink-2">{ev.actor}</span>
                  {ev.note ? ` — “${ev.note}”` : ''}
                </span>
              </span>
              <span className="hidden self-center text-2xs text-ink-3 sm:block">{ev.open ? 'still open' : ''}</span>
            </li>
          );
        })}
      </ol>
      {events.length > 6 && (
        <button type="button" onClick={() => setAll((x) => !x)} className="mt-2 rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring">
          {all ? 'Show the latest 6' : `Show all ${events.length} decisions`}
        </button>
      )}
    </div>
  );
}

// Outcomes across every case on record plus the human decision timeline. Counts only; no projected trends.
export function OutcomeLedger({ cases, onCase }) {
  const o = outcomes(cases);
  const events = decisionEvents(cases);
  const s = o.status;
  return (
    <section aria-labelledby="outcomes-title" className="grid gap-10 py-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
      <div>
        <h2 id="outcomes-title" className="font-editorial text-[26px] leading-tight text-ink">
          Outcome ledger
        </h2>
        <p className="mt-1 text-xs text-ink-3">All {o.total} cases on record, by where they ended up.</p>

        <div className="mt-6 space-y-7">
          <Proportion
            title="Authorised versus held"
            figure={`${o.authorised} authorised · ${o.held} held`}
            total={o.total}
            parts={[
              { id: 'sap', label: 'Sent to SAP automatically', n: s.submitted_to_sap, fill: 'bg-secondary' },
              { id: 'approved', label: 'Approved by a person', n: s.approved, fill: 'bg-ok' },
              { id: 'pending', label: 'Pending approval', n: s.pending_approval, fill: 'bg-accent' },
              { id: 'exception', label: 'Exception', n: s.exception, fill: 'bg-warn' },
              { id: 'rejected', label: 'Rejected', n: s.rejected, fill: 'bg-danger' },
            ]}
          />
          <Proportion
            title="Route"
            figure={`${o.route.straight} straight-through · ${o.route.human} human`}
            total={o.route.straight + o.route.human}
            parts={[
              { id: 'straight', label: 'Straight-through', n: o.route.straight, fill: 'bg-secondary' },
              { id: 'human', label: 'Human review or exception', n: o.route.human, fill: 'bg-navy-700' },
            ]}
          />
          <div>
            <Eyebrow>Pending versus completed</Eyebrow>
            <div className="mt-2 grid grid-cols-2 divide-x divide-line border-y border-line">
              <div className="py-3 pr-4">
                <div className="font-editorial text-[34px] leading-none tabular text-ink">{o.pending}</div>
                <div className="mt-1 text-2xs text-ink-3">pending a person</div>
              </div>
              <div className="py-3 pl-4">
                <div className="font-editorial text-[34px] leading-none tabular text-ink">{o.completed}</div>
                <div className="mt-1 text-2xs text-ink-3">completed (sent, approved or rejected)</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-editorial text-xl text-ink">Human decisions</h3>
          <span className="text-2xs text-ink-3">
            {events.length} recorded ·{' '}
            {Object.entries(ACTION)
              .map(([k, a]) => `${events.filter((e) => e.action === k).length} ${a.label.toLowerCase()}`)
              .join(' · ')}
          </span>
        </div>
        <Timeline events={events} onCase={onCase} />
      </div>
    </section>
  );
}
