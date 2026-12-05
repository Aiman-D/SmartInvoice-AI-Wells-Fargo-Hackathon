import React, { useState } from 'react';
import { Copy, Check, MessageSquare, Mail, FileJson, Fingerprint, Link2, GitCommitHorizontal, UserCheck } from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { vendorLink } from '../../lib/invoiceApi';
import { fmtTime } from '../invoice/shared';
import { humanize } from './caseEvidence';
import { NotifStatusBadge, DeliveryModeBadge, NotificationPreviewPanel, RetryButton, eventLabel } from '../invoice/NotificationWidgets';

// Older cases only carry `exception_email`; show it as one notification record.
function caseNotificationList(c) {
  if (c.notifications?.length) return c.notifications;
  const e = c.exception_email;
  if (!e) return [];
  return [{
    id: e.notification_id || e.id || 'exception-email',
    event_type: e.kind || 'discrepancy_or_missing_info',
    reason: e.reason || 'Case exception notification',
    delivery_mode: e.delivery_mode || 'mock',
    is_test: Boolean(e.is_test),
    to: [].concat(e.to || []).filter(Boolean),
    cc: [].concat(e.cc || []).filter(Boolean),
    subject: e.subject,
    body_preview: e.body,
    status: e.status || 'sent',
    last_error: e.last_error,
    sent_at: e.sent_at,
    updated_at: e.sent_at,
    attempts: 1,
    max_attempts: 3,
  }];
}

function defaultNotificationEvent(c) {
  if (c.classification === 'Authorised') return c.status === 'pending_approval' ? 'human_review_required' : 'authorised_payment_ready';
  if (c.classification === 'Need Review') return 'human_review_required';
  return 'discrepancy_or_missing_info';
}

// Policy-driven notifications for this case: delivery status, retry, and a composer for approvers/admins.
function CaseNotifications({ c, canAct, retryingId, onRetry, onReload }) {
  const list = caseNotificationList(c);
  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-3">
        {list.length > 0
          ? `${list.length} notification record(s)`
          : 'Policy-driven notifications for review, discrepancies, payment readiness, and failures.'}
      </p>
      {list.length === 0 ? (
        <p className="text-xs text-ink-3">No notifications recorded for this case yet.</p>
      ) : (
        <div className="space-y-3">
          {list.map((n) => (
            <article key={n.id} className="overflow-hidden rounded-lg border border-line bg-surface text-xs">
              <header className="space-y-1 border-b border-line bg-subtle/60 px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink">{eventLabel(n.event_type)}</span>
                    <NotifStatusBadge status={n.status} />
                    <DeliveryModeBadge mode={n.delivery_mode} isTest={n.is_test} />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-2xs text-ink-3">
                      {fmtTime(n.sent_at || n.updated_at)} · attempts {n.attempts ?? 0}/{n.max_attempts ?? 3}
                    </span>
                    {canAct && onRetry && <RetryButton notification={n} onRetry={onRetry} busy={retryingId === n.id} />}
                  </div>
                </div>
                {n.reason && (
                  <div>
                    <span className="text-ink-3">Why:</span> <span className="text-ink-2">{n.reason}</span>
                  </div>
                )}
                <div>
                  <span className="text-ink-3">To:</span>{' '}
                  {n.to?.length ? <span className="text-ink">{n.to.join(', ')}</span> : <span className="text-warn">No configured recipients</span>}
                  {n.cc?.length > 0 && (
                    <span className="ml-3 text-ink-3">
                      Cc: <span className="text-ink-2">{n.cc.join(', ')}</span>
                    </span>
                  )}
                </div>
                {n.last_error && <div className="rounded border border-danger/30 bg-danger-soft px-2.5 py-1.5 text-danger">{n.last_error}</div>}
                <div className="pt-1 text-[13px] font-semibold text-ink">{n.subject}</div>
              </header>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap p-3 font-sans leading-relaxed text-ink-2">{n.body_preview}</pre>
            </article>
          ))}
        </div>
      )}
      {canAct && <NotificationPreviewPanel caseId={c.id} defaultEvent={defaultNotificationEvent(c)} onSent={onReload} />}
    </div>
  );
}

const short = (h) => (h ? `${String(h).slice(0, 12)}…` : '—');

function SectionTitle({ icon: Icon, children, aside }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
        {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
        {children}
      </h3>
      {aside}
    </div>
  );
}

// Plain key/value list with fine dividers (scalar values only, like the original KV).
function Pairs({ data, empty = 'No data' }) {
  const rows = Object.entries(data || {}).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object');
  if (!rows.length) return <p className="text-xs text-ink-3">{empty}</p>;
  return (
    <dl className="divide-y divide-line">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(6rem,42%)_1fr] gap-3 py-1.5 text-xs">
          <dt className="text-ink-3">{humanize(k)}</dt>
          <dd className="break-words text-ink">{String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

const LINKED = [
  ['work_order_record', 'Work order record'],
  ['supplier', 'Supplier'],
  ['contract', 'Contract'],
  ['rate_card', 'Rate card'],
  ['approval', 'Approval'],
  ['accounting', 'Accounting'],
];

// Master-data records the agent looked up, plus separation-of-duties controls.
export function RecordsPanel({ c }) {
  const linked = c.linked || {};
  return (
    <div className="space-y-7">
      <section>
        <SectionTitle icon={Fingerprint}>Controls</SectionTitle>
        <dl className="divide-y divide-line border-y border-line">
          {[
            ['Prepared by', c.prepared_by || 'system'],
            ['Idempotency key', c.idempotency_key, true],
            ['Invoice SHA-256', short(c.file_sha256?.invoice), true],
            ['Work order SHA-256', short(c.file_sha256?.work_order), true],
          ].map(([k, v, mono]) => (
            <div key={k} className="grid grid-cols-[minmax(6rem,42%)_1fr] gap-3 py-1.5 text-xs">
              <dt className="text-ink-3">{k}</dt>
              <dd
                className={`break-all text-ink ${mono ? 'font-mono text-2xs' : ''}`}
                title={k.includes('SHA') ? c.file_sha256?.[k.startsWith('Invoice') ? 'invoice' : 'work_order'] : undefined}
              >
                {v || '—'}
              </dd>
            </div>
          ))}
          <div className="grid grid-cols-[minmax(6rem,42%)_1fr] gap-3 py-1.5 text-xs">
            <dt className="text-ink-3">Vendor reply</dt>
            <dd className="min-w-0 text-ink">
              {c.vendor_reply ? (
                <div className="space-y-1">
                  <Badge variant={c.vendor_reply.status === 'received' ? 'ok' : c.vendor_reply.status === 'expired' ? 'neutral' : 'warn'} dot>
                    {c.vendor_reply.status}
                  </Badge>
                  {c.vendor_reply.expires_at && <div className="text-ink-3">Expires {fmtTime(c.vendor_reply.expires_at)}</div>}
                  {c.vendor_reply.url && (
                    <a href={vendorLink(c.vendor_reply.url)} target="_blank" rel="noreferrer" className="block break-all text-accent underline">
                      {c.vendor_reply.url}
                    </a>
                  )}
                </div>
              ) : (
                <span className="text-ink-3">No vendor reply requested.</span>
              )}
            </dd>
          </div>
        </dl>
        {(c.revisions || []).length > 0 && (
          <ol className="mt-3 space-y-2 border-l border-line pl-4">
            {c.revisions.map((r, i) => (
              <li key={i} className="text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">Revision: {r.source}</span>
                  <span className="text-ink-3">{fmtTime(r.ts)}</span>
                </div>
                <div className="text-ink-2">
                  {r.previous_classification} to {r.new_classification}; {r.previous_status} to {r.new_status}
                </div>
                {r.message && <div className="text-ink-3">{r.message}</div>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <SectionTitle icon={Link2}>Linked records</SectionTitle>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {LINKED.map(([k, t]) => (
            <div key={k}>
              <div className="mb-1 border-b border-ink/80 pb-1 text-xs font-semibold text-ink">{t}</div>
              <Pairs data={linked[k]} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// Everything the agent produced or sent: vendor questions, the SAP payment request, email notifications.
export function OutputsPanel({ c, canAct, busy, onAskVendor, retryingId, onRetryNotification, onReload }) {
  const [copied, setCopied] = useState(false);
  const prettyJson = c.payment_request ? JSON.stringify(c.payment_request, null, 2) : '';
  const lastAsk = c.vendor_asks?.at(-1);

  return (
    <div className="space-y-7">
      {c.status === 'exception' && (
        <section>
          <SectionTitle
            icon={MessageSquare}
            aside={
              canAct && (
                <Button size="xs" onClick={onAskVendor} loading={busy}>
                  <MessageSquare /> {c.vendor_asks?.length ? 'Ask again' : 'Ask the vendor'}
                </Button>
              )
            }
          >
            Ask the vendor
          </SectionTitle>
          <p className="mb-2 text-xs text-ink-3">One plain question per open check, with a single-use reply link. The case stays held.</p>
          {(lastAsk?.questions || []).length > 0 ? (
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
              {lastAsk.questions.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ol>
          ) : (
            <p className="text-xs italic text-ink-3">No questions sent yet.</p>
          )}
          {lastAsk && (
            <p className="mt-2 text-xs text-ink-3">
              Sent to {lastAsk.to} {fmtTime(lastAsk.ts)}. Reply: {c.vendor_reply?.status}.
            </p>
          )}
        </section>
      )}

      <section>
        <SectionTitle
          icon={FileJson}
          aside={
            prettyJson && (
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(prettyJson);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
              </Button>
            )
          }
        >
          Payment request
        </SectionTitle>
        <p className="mb-2 text-xs text-ink-2">{c.sap_submission ? `SAP ${c.sap_submission.id}: ${c.sap_submission.status}` : 'Not submitted to SAP'}</p>
        {prettyJson ? (
          <pre className="max-h-96 overflow-auto rounded-lg border border-line bg-subtle p-3 font-mono text-2xs leading-relaxed text-ink">{prettyJson}</pre>
        ) : (
          <p className="text-xs text-ink-3">No payment request was created for this case.</p>
        )}
      </section>

      <section>
        <SectionTitle icon={Mail}>Email notifications</SectionTitle>
        <CaseNotifications c={c} canAct={canAct} retryingId={retryingId} onRetry={onRetryNotification} onReload={onReload} />
      </section>
    </div>
  );
}

const AGENT_OF = {
  plan: 'Planner',
  extract_invoice: 'Extraction agent',
  vision_assist: 'Extraction agent (AI vision)',
  extract_work_order: 'Extraction agent',
  match_lines: 'Line matcher (AI)',
  screen_text: 'Text screen (AI)',
  lookup_work_order: 'Lookup',
  lookup_supplier: 'Lookup',
  find_contract: 'Lookup',
  approval_for: 'Lookup',
  accounting_for: 'Lookup',
  analyse_notes: 'Notes agent',
  run_checks: 'Validation agent',
  classify: 'Classification agent',
  decide: 'Decision gate',
  build_payment_request: 'Payment agent',
  submit_to_sap: 'Payment agent',
  request_approval: 'Payment agent',
  send_exception_email: 'Exception agent',
  vendor_reply: 'Vendor loop',
  ask_vendor: 'Vendor loop',
};

const DOT = {
  ok: 'bg-ok',
  review: 'bg-warn',
  disagreement: 'bg-warn',
  error: 'bg-danger',
  skipped: 'bg-line-strong',
  override: 'bg-accent',
};

// Agent steps and human decisions in time order.
export function AuditPanel({ c }) {
  const timeline = [
    ...(c.trace || []).map((t) => ({
      ts: t.ts,
      title: `${AGENT_OF[t.step] ? `${AGENT_OF[t.step]} · ` : ''}${t.step}${t.tool ? ` (${t.tool})` : ''}`,
      text: t.summary,
      status: t.status,
    })),
    ...(c.overrides || []).map((o) => ({
      ts: o.ts,
      title: `${o.actor}: ${o.action}`,
      text: `${o.from || ''} -> ${o.to || ''} ${o.note || ''}`,
      status: 'override',
      human: true,
    })),
  ].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));

  if (!timeline.length) return <p className="text-xs text-ink-3">No audit events recorded.</p>;
  return (
    <ol className="relative space-y-3 pl-5 before:absolute before:inset-y-1 before:left-[5px] before:w-px before:bg-line">
      {timeline.map((t, i) => (
        <li key={i} className="relative text-xs">
          <span
            className={`absolute -left-5 top-1 flex h-[11px] w-[11px] items-center justify-center rounded-full ring-2 ring-surface ${DOT[t.status] || 'bg-ink-3'}`}
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-center gap-2">
            {t.human ? (
              <UserCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            ) : (
              <GitCommitHorizontal className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
            )}
            <span className="font-medium text-ink">{t.title}</span>
            {t.status && <Badge variant={t.status === 'override' ? 'accent' : t.status === 'error' ? 'danger' : 'neutral'}>{t.status}</Badge>}
            <span className="text-ink-3">{fmtTime(t.ts)}</span>
          </div>
          {t.text && <div className="mt-0.5 text-ink-2">{t.text}</div>}
        </li>
      ))}
    </ol>
  );
}
