import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MinusCircle,
  ChevronDown,
  Loader2,
  Route,
  ScanText,
  Database,
  NotebookPen,
  ShieldCheck,
  Tags,
  GitBranch,
  Send,
  Sparkles,
} from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Skeleton } from '../ui/States';
import { EASE_OUT } from '../ui/motion';

// Pipeline stages and the backend trace steps each one covers (see backend app/invoice/agent.py).
export const STAGES = [
  { id: 'plan', label: 'Planner', icon: Route, description: 'Plans the run: extract, find the work order, validate, then pay or escalate.', steps: ['plan'] },
  {
    id: 'extract',
    label: 'Extraction agent',
    icon: ScanText,
    description: 'Reads the invoice and work order, with OCR for scans and AI vision only when unsure.',
    steps: ['extract_invoice', 'vision_assist', 'extract_work_order', 'match_lines'],
  },
  {
    id: 'lookup',
    label: 'Lookup tools',
    icon: Database,
    description: 'Fetches the work order, supplier, contract, approval limit and accounting codes.',
    steps: ['lookup_work_order', 'lookup_supplier', 'find_contract', 'approval_for', 'accounting_for'],
  },
  { id: 'notes', label: 'Notes agent', icon: NotebookPen, description: 'Reads completed quantities from the technician notes.', steps: ['analyse_notes'] },
  {
    id: 'validate',
    label: 'Validation agent',
    icon: ShieldCheck,
    description: 'Runs the deterministic rule checks and screens vendor text for manipulation.',
    steps: ['screen_text', 'run_checks'],
  },
  { id: 'classify', label: 'Classification agent', icon: Tags, description: 'Rules assign Authorised, Work not done, Dispute or Need Review.', steps: ['classify'] },
  { id: 'decide', label: 'Decision gate', icon: GitBranch, description: 'Rules decide whether the invoice may be paid automatically.', steps: ['decide'] },
  {
    id: 'act',
    label: 'Payment / exception agent',
    icon: Send,
    description: 'Submits the payment request to SAP, asks for approval, or emails the exception.',
    steps: ['build_payment_request', 'submit_to_sap', 'request_approval', 'send_exception_email'],
  },
];

const RANK = { error: 3, review: 2, disagreement: 2, warning: 2, ok: 1, skipped: 0 };

// Worst status among a stage's trace steps; 'not_run' when none of its steps appear.
export function stageStatus(hits) {
  if (!hits.length) return 'not_run';
  return hits.reduce((worst, h) => ((RANK[h.status] ?? 2) > (RANK[worst] ?? 0) ? h.status : worst), 'skipped');
}

const STATUS = {
  ok: { icon: CheckCircle2, ring: 'bg-ok text-white', line: 'bg-ok/40', badge: 'ok', label: 'Completed' },
  review: { icon: AlertTriangle, ring: 'bg-warn text-white', line: 'bg-warn/40', badge: 'warn', label: 'Raised for review' },
  disagreement: { icon: AlertTriangle, ring: 'bg-warn text-white', line: 'bg-warn/40', badge: 'warn', label: 'Readers disagreed' },
  warning: { icon: AlertTriangle, ring: 'bg-warn text-white', line: 'bg-warn/40', badge: 'warn', label: 'Needs attention' },
  error: { icon: XCircle, ring: 'bg-danger text-white', line: 'bg-danger/40', badge: 'danger', label: 'Error' },
  skipped: { icon: MinusCircle, ring: 'bg-subtle text-ink-3 ring-1 ring-line-strong', line: 'bg-line', badge: 'neutral', label: 'Skipped' },
  not_run: { icon: MinusCircle, ring: 'bg-subtle text-ink-3 ring-1 ring-line', line: 'bg-line', badge: 'neutral', label: 'Not needed' },
};

const fmtMs = (ms) => {
  const n = Number(ms) || 0;
  if (n < 1) return '<1 ms';
  if (n < 1000) return `${Math.round(n)} ms`;
  return `${(n / 1000).toFixed(1)} s`;
};

// running=true: the request is in flight and the server has not reported anything yet.
//   Every stage is shown as waiting — no stage is marked done before the real trace arrives.
// trace=[…]: the real agent trace; stages reveal one after another with their actual results.
export function PipelineTimeline({ trace, running = false }) {
  const [open, setOpen] = useState(null);
  const reduce = useReducedMotion();
  const hasTrace = Array.isArray(trace);

  return (
    <ol className="relative">
      {STAGES.map((stage, i) => {
        const hits = hasTrace ? trace.filter((t) => stage.steps.includes(t.step)) : [];
        const status = hasTrace ? stageStatus(hits) : 'waiting';
        const cfg = STATUS[status] || STATUS.review; // a status the backend adds later must not blank the page
        const ms = hits.reduce((s, h) => s + (Number(h.ms) || 0), 0);
        const last = hits.filter((h) => h.summary).at(-1);
        const usedVision = hits.some((h) => h.step === 'vision_assist' && h.status !== 'skipped');
        const expanded = open === stage.id;
        const StageIcon = stage.icon;
        const isLast = i === STAGES.length - 1;

        return (
          <motion.li
            key={stage.id}
            className="relative flex gap-4 pb-1"
            initial={hasTrace ? { opacity: 0, x: -8 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, delay: hasTrace ? i * 0.11 : 0, ease: EASE_OUT }}
          >
            {/* rail */}
            <div className="relative flex w-8 shrink-0 flex-col items-center">
              <span className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full ${hasTrace ? cfg.ring : 'bg-surface ring-1 ring-line-strong'}`}>
                {hasTrace ? (
                  <cfg.icon className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <StageIcon className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                )}
              </span>
              {!isLast && (
                <span className="relative -mb-1 mt-1 w-px flex-1 overflow-hidden bg-line">
                  {hasTrace && (
                    <motion.span
                      className={`absolute inset-x-0 top-0 ${cfg.line}`}
                      initial={{ height: 0 }}
                      animate={{ height: '100%' }}
                      transition={{ duration: 0.3, delay: i * 0.11 + 0.15 }}
                    />
                  )}
                  {running && !reduce && (
                    <motion.span
                      className="absolute inset-x-0 h-6 bg-gradient-to-b from-transparent via-accent/60 to-transparent"
                      animate={{ top: ['-30%', '130%'] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
                    />
                  )}
                </span>
              )}
            </div>

            {/* content */}
            <div className={`min-w-0 flex-1 ${isLast ? 'pb-0' : 'pb-4'}`}>
              <button
                type="button"
                disabled={!hasTrace || !hits.length}
                onClick={() => setOpen(expanded ? null : stage.id)}
                aria-expanded={hasTrace && hits.length ? expanded : undefined}
                className={`group w-full rounded-lg px-3 py-2 text-left transition-colors focus-ring ${
                  hasTrace && hits.length ? 'hover:bg-subtle' : 'cursor-default'
                } ${expanded ? 'bg-subtle' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`text-sm font-semibold ${hasTrace && status === 'not_run' ? 'text-ink-3' : 'text-ink'}`}>{stage.label}</span>
                  {hasTrace && (
                    <Badge variant={cfg.badge} className="normal-case">
                      {cfg.label}
                    </Badge>
                  )}
                  {usedVision && (
                    <Badge variant="accent" className="normal-case">
                      <Sparkles className="h-3 w-3" aria-hidden="true" /> AI vision used
                    </Badge>
                  )}
                  {!hasTrace && running && <span className="text-2xs text-ink-3">Waiting for the agent</span>}
                  {hasTrace && hits.length > 0 && (
                    <span className="ml-auto flex items-center gap-2 text-2xs tabular text-ink-3">
                      {fmtMs(ms)}
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-3">{stage.description}</p>
                {hasTrace && last?.summary && <p className="mt-1.5 line-clamp-2 text-xs text-ink-2">{last.summary}</p>}
                {!hasTrace && running && <Skeleton className="mt-2 h-2.5 w-2/3" />}
              </button>

              <AnimatePresence initial={false}>
                {expanded && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1, transition: { duration: 0.25, ease: EASE_OUT } }}
                    exit={{ height: 0, opacity: 0, transition: { duration: 0.15 } }}
                    className="ml-3 mt-1 space-y-1.5 overflow-hidden border-l border-line pl-4"
                  >
                    {hits.map((h, j) => (
                      <li key={`${h.step}-${j}`} className="rounded-md bg-surface py-1 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-2xs font-medium text-ink">{h.step}</span>
                          {h.tool && <span className="font-mono text-2xs text-ink-3">{h.tool}</span>}
                          <Badge variant={STATUS[h.status]?.badge || 'neutral'}>{h.status}</Badge>
                          <span className="ml-auto text-2xs tabular text-ink-3">{fmtMs(h.ms)}</span>
                        </div>
                        {h.summary && <p className="mt-0.5 text-ink-2">{h.summary}</p>}
                      </li>
                    ))}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}

// Compact header shown while waiting: real elapsed time and an indeterminate bar (no fake percentage).
export function RunningIndicator({ elapsedMs, subject }) {
  const reduce = useReducedMotion();
  return (
    <div className="rounded-xl border border-accent/20 bg-accent-soft/50 p-4">
      <div className="flex items-center gap-3">
        <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-surface shadow-xs ring-1 ring-accent/20">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-ink">The agent is processing {subject}</div>
          <div className="text-xs text-ink-3">Stage results appear as soon as the server returns the trace.</div>
        </div>
        <span className="font-mono text-sm tabular text-ink-2" aria-live="off">
          {(elapsedMs / 1000).toFixed(1)} s
        </span>
      </div>
      <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Processing" aria-busy="true">
        {reduce ? (
          <div className="absolute inset-0 rounded-full bg-accent/40" />
        ) : (
          <motion.div
            className="absolute inset-y-0 w-1/3 rounded-full bg-brand-gradient"
            animate={{ left: ['-33%', '100%'] }}
            transition={{ duration: 1.3, repeat: Infinity, ease: [0.45, 0, 0.55, 1] }}
          />
        )}
      </div>
    </div>
  );
}
