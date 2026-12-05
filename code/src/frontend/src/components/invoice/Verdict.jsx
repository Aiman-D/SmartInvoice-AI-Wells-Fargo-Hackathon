import React from 'react';
import { CheckCircle2, XCircle, AlertOctagon, Eye } from 'lucide-react';

// One place that says, in plain words, what happened to an invoice and why.
export const VERDICT = {
  Authorised: { icon: CheckCircle2, box: 'border-ok/40 bg-ok-soft', text: 'text-ok', next: 'Payment request created for SAP.' },
  'Work not done': { icon: XCircle, box: 'border-line bg-subtle', text: 'text-ink', next: 'Not paid. The vendor is told no completed work was found.' },
  Dispute: { icon: AlertOctagon, box: 'border-danger/40 bg-danger-soft', text: 'text-danger', next: 'Not paid. An exception email goes to the vendor to resolve the mismatch.' },
  'Need Review': { icon: Eye, box: 'border-warn/40 bg-warn-soft', text: 'text-warn', next: 'Held. A person must check this before anything is paid.' },
};

const RANK = (k) => (k.status === 'FAIL' ? 0 : k.severity === 'critical' ? 1 : 2);

// Checks that did not pass, most serious first: FAIL, then critical REVIEW, then the rest.
export function issues(c) {
  return (c?.checks || []).filter((k) => k.status !== 'PASS').sort((a, b) => RANK(a) - RANK(b));
}

const firstSentence = (s) => (String(s || '').match(/^.*?[.!?](\s|$)/) || [String(s || '')])[0].trim();

// One short line for tables: the most serious issue, or why it was paid.
export function shortReason(c) {
  if (!c) return '';
  const top = issues(c)[0];
  if (top) return firstSentence(top.reason);
  if (c.classification === 'Authorised') {
    const n = (c.checks || []).length;
    return n ? `All ${n} checks passed.` : firstSentence(c.rationale);
  }
  return firstSentence(c.rationale);
}

export function ReasonCell({ c }) {
  const text = shortReason(c);
  return <span className="line-clamp-2 max-w-md text-ink-2" title={text}>{text}</span>;
}

// Big banner at the top of a case: verdict, the reasons as a short list, and what happens next.
export function VerdictBanner({ c, extra }) {
  const v = VERDICT[c.classification] || VERDICT['Need Review'];
  const Icon = v.icon;
  const list = issues(c);
  const shown = list.slice(0, 4);
  const amount = c.payment_request?.payment?.paymentAmount;
  return (
    <section className={`rounded-lg border-2 px-5 py-4 ${v.box}`} aria-label="Result">
      <div className="flex flex-wrap items-center gap-3">
        <Icon className={`h-7 w-7 shrink-0 ${v.text}`} />
        <h2 className={`text-2xl font-semibold ${v.text}`}>{c.classification || 'Not classified'}</h2>
        {extra}
      </div>
      <div className="mt-3 text-xs font-medium uppercase tracking-wide text-ink-3">Why</div>
      {shown.length ? (
        <ul className="mt-1 space-y-1.5 text-sm text-ink">
          {shown.map((k) => (
            <li key={k.id} className="flex gap-2">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${k.status === 'FAIL' ? 'bg-danger' : 'bg-warn'}`} />
              <span><span className="font-medium">{k.name}:</span> {k.reason}</span>
            </li>
          ))}
          {list.length > shown.length && (
            <li className="pl-4 text-xs text-ink-3">+{list.length - shown.length} more in the checks below</li>
          )}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-ink">{c.rationale || shortReason(c)}</p>
      )}
      <div className="mt-3 text-xs font-medium uppercase tracking-wide text-ink-3">What happens next</div>
      <p className="mt-1 text-sm text-ink">
        {v.next}
        {c.classification === 'Authorised' && typeof amount === 'number' && ` Amount: $${amount.toFixed(2)}.`}
      </p>
    </section>
  );
}
