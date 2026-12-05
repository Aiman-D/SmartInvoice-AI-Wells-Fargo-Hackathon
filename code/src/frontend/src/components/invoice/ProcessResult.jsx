import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  CircleSlash,
  Scale,
  Eye,
  ExternalLink,
  RotateCcw,
  Banknote,
  ScanText,
  Copy,
  ListChecks,
  Send,
  PauseCircle,
  MailWarning,
  ChevronDown,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { EASE_OUT } from '../ui/motion';
import { VERDICT, issues } from './Verdict';
import { StatusBadge, pct, caseAmount, caseCurrency, fmtMoney, caseInvoiceNumber, caseVendor, duplicateOf } from './shared';

// Visual identity of each outcome panel (colours from the cls-* tokens).
const OUTCOME = {
  Authorised: {
    icon: CheckCircle2,
    title: 'Authorised for payment',
    panel: 'border-cls-authorised/25 from-cls-authorised-soft',
    chip: 'bg-cls-authorised text-white',
    text: 'text-cls-authorised',
    glow: 'rgba(18,161,94,0.22)',
  },
  'Work not done': {
    icon: CircleSlash,
    title: 'Work not done',
    panel: 'border-cls-wnd/25 from-cls-wnd-soft',
    chip: 'bg-cls-wnd text-white',
    text: 'text-cls-wnd',
    glow: 'rgba(124,136,162,0.25)',
  },
  Dispute: {
    icon: Scale,
    title: 'Disputed',
    panel: 'border-cls-dispute/25 from-cls-dispute-soft',
    chip: 'bg-cls-dispute text-white',
    text: 'text-cls-dispute',
    glow: 'rgba(224,72,61,0.2)',
  },
  'Need Review': {
    icon: Eye,
    title: 'Needs review',
    panel: 'border-cls-review/30 from-cls-review-soft',
    chip: 'bg-cls-review text-white',
    text: 'text-cls-review',
    glow: 'rgba(224,138,18,0.22)',
  },
};

const DECISION_TONE = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger', neutral: 'text-ink-3' };

// What happened to the money, read from the case status, decision and side effects.
export function paymentDecision(c) {
  if (c.status === 'submitted_to_sap' || c.sap_submission) {
    return {
      icon: Send,
      tone: 'ok',
      title: 'Payment request submitted to SAP',
      detail: c.sap_submission?.id ? `SAP reference ${c.sap_submission.id} (${String(c.sap_submission.status || '').toLowerCase()})` : 'Submitted automatically.',
    };
  }
  if (c.status === 'pending_approval') {
    return { icon: PauseCircle, tone: 'warn', title: 'Held for human approval', detail: 'An approver must sign off before the payment request is sent.' };
  }
  if (c.status === 'exception') {
    return {
      icon: MailWarning,
      tone: 'danger',
      title: 'Not paid — exception raised',
      detail: c.exception_email?.to ? `Exception email sent to ${[].concat(c.exception_email.to).join(', ')}.` : 'The case is in the exception queue.',
    };
  }
  return { icon: PauseCircle, tone: 'neutral', title: c.status ? c.status.replace(/_/g, ' ') : 'No decision recorded', detail: '' };
}

// Duplicate detection result, from the duplicate.* checks and the file-hash match.
export function duplicateResult(c) {
  const dupChecks = (c.checks || []).filter((k) => k.group === 'duplicate');
  const flagged = dupChecks.filter((k) => k.status !== 'PASS');
  const ofCases = duplicateOf(c);
  return {
    clear: flagged.length === 0 && ofCases.length === 0,
    checked: dupChecks.length,
    flagged,
    ofCases,
  };
}

// ---------------------------------------------------------------------------
// Outcome hero: classification, decision, amount, primary actions
// ---------------------------------------------------------------------------
export function OutcomePanel({ c, onOpenCase, onReset }) {
  const o = OUTCOME[c.classification] || OUTCOME['Need Review'];
  const Icon = o.icon;
  const decision = paymentDecision(c);
  const DecisionIcon = decision.icon;
  const amount = caseAmount(c);
  const invNo = caseInvoiceNumber(c);
  const vendor = caseVendor(c);

  return (
    <motion.section
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.5, ease: EASE_OUT }}
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br to-surface p-6 shadow-raised sm:p-7 ${o.panel}`}
      aria-label={`Result: ${c.classification}`}
    >
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl" style={{ background: o.glow }} aria-hidden="true" />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-4">
          <motion.span
            initial={{ scale: 0.4, rotate: -20, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 18, delay: 0.15 }}
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-raised ${o.chip}`}
          >
            <Icon className="h-7 w-7" aria-hidden="true" />
          </motion.span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Classification</span>
              <span className="font-mono text-2xs text-ink-3">{c.id}</span>
              <StatusBadge value={c.status} />
            </div>
            <h2 className={`mt-1 text-2xl font-semibold tracking-tight sm:text-[28px] sm:leading-[34px] ${o.text}`}>
              {c.classification || 'No classification'}
              <span className="ml-2 text-base font-medium text-ink-2">· {o.title}</span>
            </h2>
            <p className="mt-1.5 max-w-xl text-sm text-ink-2">{VERDICT[c.classification]?.next}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
              {invNo && (
                <span>
                  Invoice <span className="font-medium text-ink">{invNo}</span>
                </span>
              )}
              {vendor && (
                <span>
                  Vendor <span className="font-medium text-ink">{vendor}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 lg:items-end">
          <div className="text-left lg:text-right">
            <div className="eyebrow">Invoice amount</div>
            <div className="mt-0.5 text-3xl font-semibold tracking-tight text-ink">
              {amount !== null ? <AnimatedNumber value={amount} format={(n) => fmtMoney(n, caseCurrency(c))} /> : <span className="text-ink-3">Unreadable</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onOpenCase}>
              <ExternalLink /> Open full case
            </Button>
            <Button variant="secondary" onClick={onReset}>
              <RotateCcw /> Process another
            </Button>
          </div>
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.3, ease: EASE_OUT }}
        className="relative mt-6 flex items-start gap-3 rounded-xl border border-line bg-surface/80 px-4 py-3 backdrop-blur-sm"
      >
        <DecisionIcon className={`mt-0.5 h-4 w-4 shrink-0 ${DECISION_TONE[decision.tone] || 'text-ink-3'}`} aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink">Payment decision: {decision.title}</div>
          {decision.detail && <div className="mt-0.5 text-xs text-ink-2">{decision.detail}</div>}
        </div>
      </motion.div>
    </motion.section>
  );
}

// ---------------------------------------------------------------------------
// Four headline facts
// ---------------------------------------------------------------------------
export function ResultMetrics({ c }) {
  const dup = duplicateResult(c);
  const checks = c.checks || [];
  const passed = checks.filter((k) => k.status === 'PASS').length;
  const failed = checks.filter((k) => k.status === 'FAIL').length;
  const review = checks.filter((k) => k.status === 'REVIEW').length;
  const conf = typeof c.confidence === 'number' ? c.confidence : null;
  const confTone = conf === null ? 'bg-ink-3' : conf >= 0.85 ? 'bg-ok' : conf >= 0.6 ? 'bg-warn' : 'bg-danger';
  const amount = caseAmount(c);

  const items = [
    {
      icon: Banknote,
      label: 'Invoice amount',
      tip: 'Total read from the invoice document.',
      value: amount !== null ? fmtMoney(amount, caseCurrency(c)) : 'Unreadable',
      sub: c.work_order?.fields?.authorized_total?.value != null ? `Work order authorises ${fmtMoney(Number(c.work_order.fields.authorized_total.value), caseCurrency(c))}` : 'No authorised total found',
    },
    {
      icon: ScanText,
      label: 'Extraction confidence',
      tip: 'How sure the reader is of the extracted fields. Below 85% the invoice is never paid automatically.',
      value: conf !== null ? pct(conf) : 'n/a',
      meter: conf,
      meterTone: confTone,
    },
    {
      icon: Copy,
      label: 'Duplicate detection',
      tip: 'File hash, invoice number, near-duplicate and work-order billing checks.',
      value: dup.clear ? 'No duplicate' : 'Possible duplicate',
      valueTone: dup.clear ? 'text-ok' : 'text-warn',
      sub: dup.ofCases.length ? `Same file as ${dup.ofCases.join(', ')}` : dup.flagged.length ? dup.flagged.map((k) => k.name).join(', ') : `${dup.checked} duplicate checks passed`,
    },
    {
      icon: ListChecks,
      label: 'Validation',
      tip: 'Deterministic rule checks. Rules, not AI, decide the outcome.',
      value: `${passed}/${checks.length} passed`,
      valueTone: failed ? 'text-danger' : review ? 'text-warn' : 'text-ok',
      sub: failed || review ? [failed && `${failed} failed`, review && `${review} for review`].filter(Boolean).join(' · ') : 'Every check passed',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((m, i) => (
        <motion.div
          key={m.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.25 + i * 0.07, ease: EASE_OUT }}
          className="rounded-lg border border-line bg-surface px-5 py-4 shadow-card"
        >
          <div className="flex items-center justify-between gap-2">
            <Tooltip content={m.tip}>
              <span tabIndex={0} className="cursor-help text-xs font-medium text-ink-3 underline decoration-dotted decoration-line-strong underline-offset-4 focus-ring rounded">
                {m.label}
              </span>
            </Tooltip>
            <m.icon className="h-4 w-4 text-ink-3" aria-hidden="true" />
          </div>
          <div className={`mt-1.5 text-xl font-semibold tracking-tight tabular ${m.valueTone || 'text-ink'}`}>{m.value}</div>
          {typeof m.meter === 'number' && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
              <motion.div className={`h-full rounded-full ${m.meterTone}`} initial={{ width: 0 }} animate={{ width: `${Math.round(m.meter * 100)}%` }} transition={{ duration: 0.8, delay: 0.4, ease: EASE_OUT }} />
            </div>
          )}
          {m.sub && <div className="mt-1.5 line-clamp-2 text-2xs text-ink-3">{m.sub}</div>}
        </motion.div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Key reasons: decision reasons, then the checks that did not pass
// ---------------------------------------------------------------------------
export function KeyReasons({ c }) {
  const [showRationale, setShowRationale] = useState(false);
  const problems = issues(c).slice(0, 5);
  const reasons = c.decision?.reasons || [];

  return (
    <div className="space-y-4">
      {reasons.length > 0 && (
        <ul className="space-y-2">
          {reasons.map((r, i) => (
            <li key={i} className="flex gap-2.5 text-sm text-ink-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}

      {problems.length > 0 ? (
        <div className="space-y-2">
          <div className="eyebrow">Checks that did not pass</div>
          {problems.map((k) => (
            <div key={k.id} className={`flex gap-3 rounded-lg border px-3.5 py-2.5 ${k.status === 'FAIL' ? 'border-danger/20 bg-danger-soft/60' : 'border-warn/25 bg-warn-soft/60'}`}>
              {k.status === 'FAIL' ? (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                  {k.name}
                  <Badge variant={k.status === 'FAIL' ? 'danger' : 'warn'}>{k.status === 'FAIL' ? 'Failed' : 'Review'}</Badge>
                </div>
                <p className="mt-0.5 text-xs text-ink-2">{k.reason}</p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-ok/20 bg-ok-soft/60 px-3.5 py-2.5 text-sm text-ok">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> All {(c.checks || []).length} checks passed.
        </div>
      )}

      {c.rationale && (
        <div>
          <button type="button" onClick={() => setShowRationale((v) => !v)} aria-expanded={showRationale} className="inline-flex items-center gap-1 rounded text-xs font-medium text-accent hover:underline focus-ring">
            Full rationale <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showRationale ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          <AnimatePresence initial={false}>
            {showRationale && (
              <motion.p
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="mt-2 overflow-hidden text-sm leading-relaxed text-ink-2"
              >
                {c.rationale}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Validation summary: one row per check group, expandable to the checks
// ---------------------------------------------------------------------------
const GROUP_LABEL = {
  completeness: 'Completeness',
  contract: 'Contract & rates',
  duplicate: 'Duplicates',
  quantity: 'Quantities',
  security: 'Security screen',
  work_order: 'Work order match',
};

export function ValidationSummary({ checks = [] }) {
  const [open, setOpen] = useState(null);
  const groups = {};
  checks.forEach((k) => (groups[k.group || 'other'] ||= []).push(k));

  return (
    <ul className="divide-y divide-line">
      {Object.entries(groups).map(([g, list]) => {
        const passed = list.filter((k) => k.status === 'PASS').length;
        const fail = list.some((k) => k.status === 'FAIL');
        const review = list.some((k) => k.status === 'REVIEW');
        const tone = fail ? 'bg-danger' : review ? 'bg-warn' : 'bg-ok';
        const expanded = open === g;
        return (
          <li key={g}>
            <button type="button" onClick={() => setOpen(expanded ? null : g)} aria-expanded={expanded} className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-subtle/60 focus-ring">
              <span className={`h-2 w-2 shrink-0 rounded-full ${tone}`} aria-hidden="true" />
              <span className="flex-1 text-[13px] font-medium text-ink">{GROUP_LABEL[g] || g.replace(/_/g, ' ')}</span>
              <span className="text-xs tabular text-ink-3">
                {passed}/{list.length}
              </span>
              <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-subtle sm:block">
                <span className={`block h-full rounded-full ${tone}`} style={{ width: `${(passed / list.length) * 100}%` }} />
              </span>
              <ChevronDown className={`h-3.5 w-3.5 text-ink-3 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
              {expanded && (
                <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden bg-subtle/40">
                  {list.map((k) => (
                    <li key={k.id} className="flex gap-2.5 px-5 py-2 pl-10 text-xs">
                      {k.status === 'PASS' ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" aria-hidden="true" />
                      ) : k.status === 'FAIL' ? (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <span className="font-medium text-ink">{k.name}</span>
                        <span className="text-ink-3"> — {k.reason}</span>
                      </div>
                    </li>
                  ))}
                </motion.ul>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}
