import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ChevronDown, Copy as CopyIcon } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { EASE_OUT } from '../ui/motion';
import { VERDICT, issues, shortReason } from '../invoice/Verdict';
import { VendorRiskChip } from '../invoice/VendorRisk';
import { StatusBadge, caseVendor, caseInvoiceNumber, caseWorkOrder, caseAmount, fmtMoney, fmtDate, relativeTime, pct, duplicateOf } from '../invoice/shared';

// Classification colour treatment for the editorial headline (cls-* tokens).
export const CLASS_INK = {
  Authorised: {
    text: 'text-cls-authorised',
    rule: 'bg-cls-authorised-dot',
    soft: 'bg-cls-authorised-soft',
  },
  'Work not done': {
    text: 'text-cls-wnd',
    rule: 'bg-cls-wnd-dot',
    soft: 'bg-cls-wnd-soft',
  },
  Dispute: {
    text: 'text-cls-dispute',
    rule: 'bg-cls-dispute-dot',
    soft: 'bg-cls-dispute-soft',
  },
  'Need Review': {
    text: 'text-cls-review',
    rule: 'bg-cls-review-dot',
    soft: 'bg-cls-review-soft',
  },
};

const ROUTE_LABEL = {
  straight_through: 'Straight through',
  human_review: 'Human review',
  exception: 'Exception',
};

function Fact({ label, children, mono = false }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-baseline gap-3 py-2">
      <dt className="text-2xs font-medium uppercase tracking-[0.08em] text-ink-3">{label}</dt>
      <dd className={`min-w-0 break-words text-[13px] text-ink ${mono ? 'font-mono text-xs' : ''}`}>{children}</dd>
    </div>
  );
}

// What happens next, from the case's actual status (a decision changes it), else the classification default.
function nextStep(c, v, currency) {
  const sap = c.sap_submission;
  if (c.status === 'pending_approval') return 'Held for approval. Nothing is paid until a different approver approves it.';
  if (c.status === 'approved') return `Approved${sap ? ` and submitted to SAP as ${sap.id}` : ''}.`;
  if (c.status === 'rejected') return 'Rejected. Nothing is paid and the case is closed.';
  const amount = c.payment_request?.payment?.paymentAmount;
  return `${v.next}${c.classification === 'Authorised' && c.status === 'submitted_to_sap' && typeof amount === 'number' ? ` Amount: ${fmtMoney(amount, currency)}.` : ''}`;
}

// Editorial case summary: classification as the headline, one plain sentence, what happens next, key facts.
export function CaseHeadline({ c, currency, onOpenCase }) {
  const [openRationale, setOpenRationale] = useState(false);
  const v = VERDICT[c.classification] || VERDICT['Need Review'];
  const ink = CLASS_INK[c.classification] || CLASS_INK['Need Review'];
  const Icon = v.icon;
  const open = issues(c);
  const amount = caseAmount(c);
  const dups = duplicateOf(c);
  const conf = typeof c.confidence === 'number' ? c.confidence : null;

  return (
    <motion.header
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT }}
      className="grid gap-8 lg:grid-cols-12"
    >
      <div className="relative min-w-0 pl-5 lg:col-span-8">
        <span className={`absolute inset-y-1 left-0 w-[3px] rounded-full ${ink.rule}`} aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
          <span className="font-mono normal-case tracking-normal text-ink-2">{c.id}</span>
          <span aria-hidden="true">·</span>
          <span>Classification</span>
          {c.created_at && (
            <>
              <span aria-hidden="true">·</span>
              <span className="normal-case tracking-normal" title={new Date(c.created_at).toLocaleString()}>
                processed {relativeTime(c.created_at)}
              </span>
            </>
          )}
        </div>

        <h1 className={`mt-2 flex items-center gap-3 text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[52px] ${ink.text}`}>
          <Icon className="h-9 w-9 shrink-0 sm:h-11 sm:w-11" strokeWidth={1.75} aria-hidden="true" />
          {c.classification || 'Not classified'}
        </h1>

        <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-ink">{shortReason(c) || c.rationale}</p>
        {open.length > 1 && <p className="mt-1 text-xs text-ink-3">{open.length} checks did not pass — they are listed first in the evidence inspector.</p>}

        <div className="mt-4 flex items-start gap-2 text-sm text-ink-2">
          <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
          <span>
            <span className="font-medium text-ink">What happens next.</span> {nextStep(c, v, currency)}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <StatusBadge value={c.status} />
          <Badge variant="accent" className="normal-case">
            Route: {ROUTE_LABEL[c.decision?.route] || c.decision?.route || 'n/a'}
          </Badge>
          {c.vendor_risk && <VendorRiskChip risk={c.vendor_risk} />}
          {dups.length > 0 && (
            <button type="button" onClick={() => onOpenCase(dups[0])} title="Open the case that already holds this invoice file" className="rounded focus-ring">
              <Badge variant="warn" className="normal-case">
                <CopyIcon className="h-3 w-3" aria-hidden="true" /> Duplicate of {dups[0]}
              </Badge>
            </button>
          )}
          {c.rationale && (
            <button
              type="button"
              onClick={() => setOpenRationale((o) => !o)}
              aria-expanded={openRationale}
              className="ml-1 inline-flex items-center gap-1 rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring"
            >
              Full rationale <ChevronDown className={`h-3.5 w-3.5 transition-transform ${openRationale ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
        <AnimatePresence initial={false}>
          {openRationale && (
            <motion.p
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
              className="mt-3 max-w-2xl overflow-hidden border-l-2 border-line pl-4 text-sm leading-relaxed text-ink-2"
            >
              {c.rationale}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* key facts: fine dividers, no card */}
      <div className="lg:col-span-4 lg:border-l lg:border-line lg:pl-8">
        <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">Invoice amount</div>
        <div className="mt-1 text-[34px] font-semibold leading-none tracking-[-0.02em] tabular text-ink">
          {amount === null ? 'Unreadable' : fmtMoney(amount, currency)}
        </div>
        <dl className="mt-4 divide-y divide-line border-y border-line">
          <Fact label="Vendor">{caseVendor(c) || '—'}</Fact>
          <Fact label="Invoice no." mono>
            {caseInvoiceNumber(c) || '—'}
          </Fact>
          <Fact label="Work order" mono>
            {caseWorkOrder(c) || '—'}
          </Fact>
          <Fact label="Invoice date">{c.invoice?.fields?.invoice_date?.value ? fmtDate(c.invoice.fields.invoice_date.value) : '—'}</Fact>
          <Fact label="Confidence">
            {conf === null ? (
              '—'
            ) : (
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-subtle">
                  <motion.span
                    className={`block h-full rounded-full ${conf >= 0.85 ? 'bg-ok' : conf >= 0.6 ? 'bg-warn' : 'bg-danger'}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.round(conf * 100)}%` }}
                    transition={{ duration: 0.7, ease: EASE_OUT }}
                  />
                </span>
                <span className="tabular font-medium">{pct(conf)}</span>
              </span>
            )}
          </Fact>
          <Fact label="Prepared by">{c.prepared_by || 'system'}</Fact>
        </dl>
      </div>
    </motion.header>
  );
}
