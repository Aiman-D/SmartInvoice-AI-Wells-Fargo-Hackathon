import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Gavel, KeyRound, LogIn, Workflow } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { relativeTime } from '../invoice/shared';

const KINDS = [
  { id: 'decision', label: 'Decisions', Icon: Gavel, dot: 'bg-accent' },
  { id: 'role', label: 'Role changes', Icon: KeyRound, dot: 'bg-warn' },
  { id: 'access', label: 'Sign-ins', Icon: LogIn, dot: 'bg-navy-400' },
  { id: 'pipeline', label: 'Pipeline', Icon: Workflow, dot: 'bg-secondary' },
];
const VERB = { approve: 'approved', reject: 'rejected', override: 'overrode' };
const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

// One chronological journal from the hash-chained invoice audit log and the access log. Read-only.
export function ActivityJournal({ entries, sources, onOpenCase, onNavigate }) {
  const [kind, setKind] = useState('all');
  const [limit, setLimit] = useState(12);
  const shown = kind === 'all' ? entries : entries.filter((e) => e.kind === kind);
  const list = shown.slice(0, limit);

  return (
    <section aria-labelledby="journal-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="journal-title" className="font-editorial text-[26px] leading-tight text-ink">
          Activity journal
        </h2>
        <button
          type="button"
          onClick={() => onNavigate('invoice-controls')}
          className="rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring"
        >
          Full audit ledger
        </button>
      </div>
      <p className="mt-1 text-xs text-ink-3">{sources}</p>

      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter journal">
        {[{ id: 'all', label: 'All' }, ...KINDS].map((k) => {
          const n = k.id === 'all' ? entries.length : entries.filter((e) => e.kind === k.id).length;
          const on = kind === k.id;
          return (
            <button
              key={k.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setKind(k.id);
                setLimit(12);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors focus-ring ${
                on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3'
              }`}
            >
              {k.dot && <span className={`h-1.5 w-1.5 rounded-full ${k.dot}`} aria-hidden="true" />}
              {k.label} <span className={`font-mono ${on ? 'text-white/70' : 'text-ink-3'}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {list.length ? (
        <ol className="relative mt-4 border-l border-line-strong pl-5">
          <AnimatePresence initial={false}>
            {list.map((e) => {
              const k = KINDS.find((x) => x.id === e.kind);
              return (
                <motion.li
                  key={e.key}
                  layout="position"
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="relative pb-3.5 last:pb-0"
                >
                  <span className={`absolute -left-[1.45rem] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-canvas ${k.dot}`} aria-hidden="true" />
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 text-xs leading-relaxed text-ink-2">
                      <k.Icon className="mr-1 inline h-3 w-3 -translate-y-px text-ink-3" aria-hidden="true" />
                      {e.kind === 'decision' ? (
                        <>
                          <span className="font-medium text-ink">{e.actor}</span> {VERB[e.action] || e.action}{' '}
                          {e.caseId && (
                            <button
                              type="button"
                              onClick={() => onOpenCase(e.caseId)}
                              className="rounded font-mono font-medium text-accent hover:underline focus-ring"
                            >
                              {e.caseId}
                            </button>
                          )}
                          {e.from && e.to && (
                            <span className="text-ink-3">
                              {' '}
                              · {e.from} → {e.to}
                            </span>
                          )}
                          {e.note && <span className="block truncate text-ink-3">“{e.note}”</span>}
                        </>
                      ) : e.kind === 'pipeline' ? (
                        <>
                          {e.label}{' '}
                          {e.caseId && (
                            <button
                              type="button"
                              onClick={() => onOpenCase(e.caseId)}
                              className="rounded font-mono text-ink hover:text-accent hover:underline focus-ring"
                            >
                              {e.caseId}
                            </button>
                          )}
                          <span className="text-ink-3"> · {e.actor}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-medium text-ink">{e.actor}</span> <span className="text-ink-3">·</span> {e.label}
                        </>
                      )}
                    </p>
                    <time
                      dateTime={new Date(e.ts).toISOString()}
                      title={new Date(e.ts).toLocaleString()}
                      className="shrink-0 text-right text-2xs tabular text-ink-3"
                    >
                      <span className="block font-mono text-ink-2">{clock(e.ts)}</span>
                      {relativeTime(e.ts)}
                    </time>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      ) : (
        <p className="mt-4 rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-xs text-ink-3">
          No events of this kind have been recorded.
        </p>
      )}
      {shown.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + 12)}
          className="mt-3 rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring"
        >
          Show {Math.min(12, shown.length - limit)} more of {shown.length - limit}
        </button>
      )}
    </section>
  );
}
