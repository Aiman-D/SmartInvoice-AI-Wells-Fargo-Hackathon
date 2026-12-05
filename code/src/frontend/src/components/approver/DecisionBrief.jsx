import React from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Lock, ShieldCheck, PenLine, AlertOctagon, AlertTriangle, Scale, X } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { STATUS_LABEL, fmtMoney, pct, relativeTime } from '../invoice/shared';
import { issues } from '../invoice/Verdict';
import { CLASS_DOT } from './DecisionLedger';

function Eyebrow({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-navy-300">{children}</div>;
}

// Billed against the work-order budget, drawn for a dark surface. Only values the case actually has.
function BudgetLine({ r }) {
  if (r.amount === null && r.budget === null)
    return <p className="text-xs text-navy-300">Neither the invoice total nor the work-order budget could be read.</p>;
  if (r.amount === null) return <p className="text-xs text-navy-300">Invoice total unreadable · work order authorises {fmtMoney(r.budget, r.currency)}.</p>;
  if (r.budget === null) return <p className="text-xs text-navy-300">Billed {fmtMoney(r.amount, r.currency)} · no authorised amount on the work order.</p>;
  const max = Math.max(r.amount, r.budget) * 1.04;
  const over = r.amount - r.budget;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-navy-200">
          Billed <span className="font-mono text-white">{fmtMoney(r.amount, r.currency)}</span>
        </span>
        <span className={`font-medium ${over > 0 ? 'text-[#FF9C8F]' : 'text-[#7FE0C2]'}`}>
          {over === 0 ? 'on budget' : `${fmtMoney(Math.abs(over), r.currency)} ${over > 0 ? 'over' : 'under'}`}
        </span>
      </div>
      <div
        className="relative mt-2 h-2 rounded-full bg-white/10"
        role="img"
        aria-label={`Billed ${fmtMoney(r.amount, r.currency)} against ${fmtMoney(r.budget, r.currency)} authorised`}
      >
        <motion.span
          className={`absolute inset-y-0 left-0 rounded-full ${over > 0 ? 'bg-[#FF9C8F]' : 'bg-[#5FD4CF]'}`}
          initial={{ width: 0 }}
          animate={{ width: `${(r.amount / max) * 100}%` }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
        />
        <span className="absolute -inset-y-1 w-0.5 rounded bg-white" style={{ left: `${(r.budget / max) * 100}%` }} aria-hidden="true" />
      </div>
      <div className="mt-1 text-right text-2xs text-navy-300">
        Work order authorises <span className="font-mono text-navy-100">{fmtMoney(r.budget, r.currency)}</span>
      </div>
    </div>
  );
}

function Eligibility({ r }) {
  const e = r.elig;
  const tone =
    e.state === 'blocked'
      ? { Icon: Lock, box: 'border-white/25 bg-white/[0.06]', title: 'You cannot approve this case' }
      : e.state === 'held'
        ? { Icon: PenLine, box: 'border-[#F5B85C]/40 bg-[#F5B85C]/10', title: 'You can decide, with a note to approve' }
        : { Icon: ShieldCheck, box: 'border-[#5FD4CF]/40 bg-[#5FD4CF]/10', title: 'You can decide this case' };
  const { Icon } = tone;
  return (
    <div className={`rounded-lg border p-3 ${tone.box}`}>
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {tone.title}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-navy-200">{e.text}</p>
      {e.state === 'blocked' && <p className="mt-1 text-xs leading-relaxed text-navy-200">You can still reject it in the workbench.</p>}
      <p className="mt-2 text-2xs text-navy-300">The server enforces these rules; this panel only explains them.</p>
    </div>
  );
}

// The one navy panel on the page: why the selected case needs a person, under which policy, and whether you can act.
export function DecisionBrief({ r, onOpen, onClose }) {
  const c = r.c;
  const reasons = c.decision?.reasons || [];
  const tier = c.linked?.approval;
  const top = issues(c).slice(0, 3);
  const more = issues(c).length - top.length;

  return (
    <motion.article
      key={r.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
      aria-label={`Decision brief for ${r.id}`}
      className="rounded-2xl bg-navy-gradient p-5 text-navy-100 shadow-pop ring-1 ring-navy-800"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-navy-300">
          <span className="font-mono text-xs font-semibold text-white">{r.id}</span>
          <span aria-hidden="true">·</span>
          <span>{STATUS_LABEL[c.status] || c.status}</span>
          {r.since && (
            <>
              <span aria-hidden="true">·</span>
              <span>waiting {relativeTime(r.since).replace(' ago', '')}</span>
            </>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close brief"
            className="-mr-1 -mt-1 rounded-md p-1.5 text-navy-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <h2 className="mt-2 flex items-center gap-2.5 font-editorial text-[28px] leading-tight text-white">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${CLASS_DOT[c.classification] || 'bg-navy-300'}`} aria-hidden="true" />
        {c.classification}
      </h2>
      <p className="mt-0.5 text-xs text-navy-200">
        {r.vendor || <span className="italic">vendor unreadable</span>} · confidence <span className="font-mono text-white">{pct(r.confidence)}</span>
      </p>

      <section className="mt-4 border-t border-white/10 pt-3.5">
        <Eyebrow>Amount against work order</Eyebrow>
        <div className="mt-2">
          <BudgetLine r={r} />
        </div>
      </section>

      <section className="mt-4 border-t border-white/10 pt-3.5">
        <Eyebrow>Why a person must decide</Eyebrow>
        {reasons.length ? (
          <ul className="mt-1.5 space-y-1.5">
            {reasons.map((t, i) => (
              <li key={i} className="text-[13px] leading-relaxed text-navy-100">
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-xs text-navy-300">The case records no routing reason.</p>
        )}
      </section>

      {tier && (
        <section className="mt-4 border-t border-white/10 pt-3.5">
          <Eyebrow>Approval policy</Eyebrow>
          <div className="mt-1.5 flex items-start gap-2.5">
            <Scale className="mt-0.5 h-4 w-4 shrink-0 text-[#5FD4CF]" aria-hidden="true" />
            <div className="text-[13px] leading-relaxed">
              <div className="text-white">
                Tier {tier.tier}
                {tier.role ? ` · ${tier.role}` : ''}
              </div>
              <div className="text-xs text-navy-200">
                {tier.max !== null && tier.max !== undefined ? `Up to ${fmtMoney(Number(tier.max), r.currency)}` : 'No upper limit'}
                {' · '}
                {tier.human_approval
                  ? 'a person must approve at this tier'
                  : tier.auto_eligible
                    ? 'auto-approval allowed when every check passes'
                    : 'not auto-eligible'}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="mt-4 border-t border-white/10 pt-3.5">
        <Eyebrow>{top.length ? 'Unresolved checks' : 'Checks'}</Eyebrow>
        {top.length ? (
          <ul className="mt-1.5 space-y-2">
            {top.map((k) => {
              const fail = k.status === 'FAIL';
              const KIcon = fail ? AlertOctagon : AlertTriangle;
              return (
                <li key={k.id} className="flex gap-2">
                  <KIcon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${fail ? 'text-[#FF9C8F]' : 'text-[#F5B85C]'}`} aria-label={k.status} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-white">{k.name}</div>
                    <p className="line-clamp-2 text-xs text-navy-200">{k.reason}</p>
                  </div>
                </li>
              );
            })}
            {more > 0 && <li className="pl-5 text-2xs text-navy-300">+{more} more in the workbench</li>}
          </ul>
        ) : (
          <p className="mt-1.5 text-xs text-navy-200">All {r.checks.total} checks passed.</p>
        )}
      </section>

      <section className="mt-4 border-t border-white/10 pt-3.5">
        <Eyebrow>Your authority</Eyebrow>
        <div className="mt-2">
          <Eligibility r={r} />
        </div>
      </section>

      <button
        type="button"
        onClick={() => onOpen(r.id)}
        className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-white text-sm font-semibold text-navy-900 transition-colors hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
      >
        Open in Workbench <ArrowUpRight className="h-4 w-4" />
      </button>
      <p className="mt-2 text-center text-2xs text-navy-300">Approve, reject and override happen only in the workbench.</p>
    </motion.article>
  );
}
