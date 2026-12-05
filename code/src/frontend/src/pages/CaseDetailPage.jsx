import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Copy, Check, AlertTriangle, ThumbsUp, ThumbsDown, Gavel, MessageSquare } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi, vendorLink } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner, EmptyState } from '../components/ui/States';
import { DocumentViewer } from '../components/invoice/DocumentViewer';
import { ChecksList } from '../components/invoice/ChecksList';
import { WhatWouldPass } from '../components/invoice/WhatWouldPass';
import { ReviewAgentPanel } from '../components/invoice/ReviewAgentPanel';
import { VendorRiskChip } from '../components/invoice/VendorRisk';
import { CaseCostCard } from '../components/invoice/CostPanel';
import { VerdictBanner } from '../components/invoice/Verdict';
import { AgentGraph } from '../components/invoice/AgentGraph';
import { PrecedentsCard } from '../components/invoice/LearningCard';
import { NotifStatusBadge, DeliveryModeBadge, NotificationPreviewPanel, RetryButton, eventLabel } from '../components/invoice/NotificationWidgets';
import { ClassBadge, StatusBadge, ConfBar, KV, SimpleTable, BackendRequired, useBackendReady, openCase, duplicateOf, pct, fmtTime, CLASSES } from '../components/invoice/shared';

const AGENT_OF = {
  plan: 'Planner', extract_invoice: 'Extraction agent', vision_assist: 'Extraction agent (AI vision)', extract_work_order: 'Extraction agent', match_lines: 'Line matcher (AI)', screen_text: 'Text screen (AI)',
  lookup_work_order: 'Lookup', lookup_supplier: 'Lookup', find_contract: 'Lookup', approval_for: 'Lookup', accounting_for: 'Lookup',
  analyse_notes: 'Notes agent', run_checks: 'Validation agent', classify: 'Classification agent', decide: 'Decision gate',
  build_payment_request: 'Payment agent', submit_to_sap: 'Payment agent', request_approval: 'Payment agent',
  send_exception_email: 'Exception agent', vendor_reply: 'Vendor loop', ask_vendor: 'Vendor loop',
};
const short = (h) => (h ? `${String(h).slice(0, 12)}...` : '');
const show = (v) => (v === null || v === undefined || v === '' ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function CaseDetailPage() {
  const { setActiveTab, activeRole, roleConfig, addToast } = useApp();
  const { ready } = useBackendReady();
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [doc, setDoc] = useState('invoice');
  const [hl, setHl] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [overrideCls, setOverrideCls] = useState(CLASSES[0]);
  const [note, setNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [retryingId, setRetryingId] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setError('');
    try {
      setC(await invoiceApi.getCase(id));
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const askVendor = async () => {
    setBusy(true);
    try {
      const r = await invoiceApi.askVendor(id);
      addToast(`${r.questions.length} question(s) emailed to ${r.to}`, 'success');
      await load();
    } catch (e) {
      addToast(e.status === 403 ? 'Only an approver or admin can contact the vendor.' : `Could not ask the vendor: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (action) => {
    if (action === 'override' && !note.trim()) {
      addToast('An override needs a note.', 'warning');
      return;
    }
    setBusy(true);
    setDecisionError('');
    try {
      await invoiceApi.decide(id, { action, note, ...(action === 'override' ? { classification: overrideCls } : {}) });
      addToast(`Case ${action} recorded`, 'success');
      setNote('');
      await load();
    } catch (e) {
      const denied = e.status === 403 || e.status === 401;
      if (denied) setDecisionError(e.message);
      addToast(denied ? e.message : `Failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const retryNotif = async (notificationId) => {
    setRetryingId(notificationId);
    try {
      const res = await invoiceApi.retryNotification(notificationId);
      addToast(
        res.status === 'sent' ? `Notification ${res.id} sent.` : `Retry finished with status: ${res.status}`,
        res.status === 'sent' ? 'success' : 'warning'
      );
      await load();
    } catch (e) {
      addToast(e.message || 'Retry failed.', 'error');
    } finally {
      setRetryingId('');
    }
  };

  const back = (
    <Button variant="secondary" size="sm" onClick={() => setActiveTab(roleConfig.homeTab)}><ArrowLeft /> Back</Button>
  );
  if (!ready) return <div className="space-y-6"><PageHeader title="Case" actions={back} /><BackendRequired /></div>;
  if (!id) return <div className="space-y-6"><PageHeader title="Case" actions={back} /><EmptyState title="No case selected" description="Open a case from the dashboard or exception queue." /></div>;
  if (error) return <div className="space-y-6"><PageHeader title={id} actions={back} /><ErrorBanner message={error} onRetry={load} /></div>;
  if (!c) return <div className="text-sm text-ink-3">Loading case...</div>;

  const fieldsOf = (d) => (d === 'invoice' ? c.invoice?.fields : c.work_order?.fields) || {};
  const fieldRows = Object.entries(fieldsOf(doc));
  const canAct = ['company', 'admin'].includes(activeRole);
  const qty = c.notes_analysis?.quantities || {};
  const linked = c.linked || {};
  const prettyJson = c.payment_request ? JSON.stringify(c.payment_request, null, 2) : '';
  const dups = duplicateOf(c);
  const humanRouted = c.decision?.route && c.decision.route !== 'straight_through';
  const timeline = [...(c.trace || []).map((t) => ({ ts: t.ts, title: `${AGENT_OF[t.step] ? `${AGENT_OF[t.step]} · ` : ''}${t.step}${t.tool ? ` (${t.tool})` : ''}`, text: t.summary, status: t.status })),
    ...(c.overrides || []).map((o) => ({ ts: o.ts, title: `${o.actor}: ${o.action}`, text: `${o.from || ''} -> ${o.to || ''} ${o.note || ''}`, status: 'override' }))]
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)));

  return (
    <div className="space-y-6">
      <PageHeader
        meta={c.id}
        title={`Invoice ${show(c.invoice?.fields?.invoice_number?.value)} / ${show(c.work_order?.fields?.wo_number?.value || c.invoice?.fields?.wo_reference?.value)}`}
        actions={back}
      />
      <VerdictBanner c={c} />
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-5 py-3">
        <span className="text-xs text-ink-3">Confidence</span><ConfBar value={c.confidence} />
        <span className="text-xs text-ink-3">Route</span><Badge variant="accent">{c.decision?.route || 'n/a'}</Badge>
        <span className="text-xs text-ink-3">Status</span><StatusBadge value={c.status} />
        {c.vendor_risk && <VendorRiskChip risk={c.vendor_risk} />}
        {dups.length > 0 && (
          <button type="button" onClick={() => openCase(setActiveTab, dups[0])} title="Open the case that already holds this invoice file">
            <Badge variant="warn" className="normal-case">Duplicate of {dups[0]}</Badge>
          </button>
        )}
      </div>
      <details className="text-sm text-ink-2"><summary className="cursor-pointer text-xs text-ink-3">Full rationale</summary><p className="mt-1">{c.rationale}</p></details>

      {humanRouted && c.classification === 'Authorised' && (
        <div className="flex gap-3 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">Authorised, but held for a person to approve</div>
            <ul className="mt-1 list-disc pl-4 text-xs">{(c.decision.reasons || []).map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>
        </div>
      )}

      {decisionError && (
        <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div><div className="font-medium">Action blocked</div><div className="text-xs">{decisionError}</div></div>
        </div>
      )}

      <PrecedentsCard precedents={c.precedents} />

      {c.status === 'exception' && (
        <Card title="Ask the vendor" subtitle="One plain question per open check, with a single-use reply link. The case stays held.">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
            {(c.vendor_asks?.at(-1)?.questions || []).map((q, i) => <li key={i}>{q}</li>)}
          </ol>
          {c.vendor_asks?.length > 0 && (
            <p className="mt-2 text-xs text-ink-3">Sent to {c.vendor_asks.at(-1).to} {fmtTime(c.vendor_asks.at(-1).ts)}. Reply: {c.vendor_reply?.status}.</p>
          )}
          {canAct && (
            <Button size="sm" className="mt-3" onClick={askVendor} loading={busy}>
              <MessageSquare /> {c.vendor_asks?.length ? 'Ask again' : 'Ask the vendor'}
            </Button>
          )}
        </Card>
      )}

      {humanRouted && (
        <ReviewAgentPanel
          key={c.id}
          caseId={c.id}
          investigation={c.investigation}
          canRun={canAct}
          onDone={load}
          onError={(e) => addToast(e.status === 403 ? 'Only an approver or admin can run the review agent.' : `Review agent failed: ${e.message}`, 'error')}
        />
      )}

      {canAct && (
        <Card title="Reviewer actions">
          <div className="flex flex-wrap items-end gap-3">
            <Button size="sm" onClick={() => decide('approve')} loading={busy} disabled={c.status !== 'pending_approval'}><ThumbsUp /> Approve and submit to SAP</Button>
            <Button size="sm" variant="danger" onClick={() => decide('reject')} loading={busy}><ThumbsDown /> Reject</Button>
            <select value={overrideCls} onChange={(e) => setOverrideCls(e.target.value)} className="h-8 rounded-md border border-line-strong bg-surface px-2 text-xs">
              {CLASSES.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required for override)" className="h-8 min-w-[16rem] flex-1 rounded-md border border-line-strong bg-surface px-2 text-xs" />
            <Button size="sm" variant="secondary" onClick={() => decide('override')} loading={busy}><Gavel /> Override classification</Button>
          </div>
        </Card>
      )}

      <Card title="Controls" subtitle="Separation of duties, idempotency and vendor loop">
        <div className="grid gap-4 md:grid-cols-2">
          <KV data={{ prepared_by: c.prepared_by, idempotency_key: c.idempotency_key, invoice_sha256: short(c.file_sha256?.invoice), work_order_sha256: short(c.file_sha256?.work_order) }} />
          <div className="text-xs">
            <div className="text-ink-3">Vendor reply</div>
            {c.vendor_reply ? (
              <div className="mt-1 space-y-1">
                <Badge variant={c.vendor_reply.status === 'received' ? 'ok' : c.vendor_reply.status === 'expired' ? 'neutral' : 'warn'} dot>{c.vendor_reply.status}</Badge>
                {c.vendor_reply.expires_at && <div className="text-ink-3">Expires {fmtTime(c.vendor_reply.expires_at)}</div>}
                {c.vendor_reply.url && <a href={vendorLink(c.vendor_reply.url)} target="_blank" rel="noreferrer" className="block break-all text-accent underline">{c.vendor_reply.url}</a>}
              </div>
            ) : <div className="mt-1 text-ink-3">No vendor reply requested.</div>}
          </div>
        </div>
        {(c.revisions || []).length > 0 && (
          <ol className="mt-4 space-y-2 border-l border-line pl-4">
            {c.revisions.map((r, i) => (
              <li key={i} className="text-xs">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">Revision: {r.source}</span><span className="text-ink-3">{fmtTime(r.ts)}</span></div>
                <div className="text-ink-2">{r.previous_classification} to {r.new_classification}; {r.previous_status} to {r.new_status}</div>
                {r.message && <div className="text-ink-3">{r.message}</div>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Document"
          action={
            <div className="flex gap-1">
              {['invoice', 'work_order'].map((d) => (
                <Button key={d} size="xs" variant={doc === d ? 'primary' : 'secondary'} onClick={() => { setDoc(d); setHl(null); }}>
                  {d === 'invoice' ? 'Invoice' : 'Work order'}
                </Button>
              ))}
            </div>
          }
        >
          <DocumentViewer caseId={c.id} doc={doc} highlight={hl} />
        </Card>
        <Card title="Extracted fields" bodyClassName="p-0">
          <div className="max-h-[36rem] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead><tr className="border-b border-line text-ink-3"><th className="px-3 py-2">Field</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">Confidence</th><th className="px-3 py-2">Method</th></tr></thead>
              <tbody>
                {fieldRows.map(([k, f]) => (
                  <tr
                    key={k}
                    onMouseEnter={() => f?.source?.bbox && setHl({ doc, bbox: f.source.bbox })}
                    onMouseLeave={() => setHl(null)}
                    className="border-b border-line last:border-0 hover:bg-subtle"
                  >
                    <td className="px-3 py-1.5 text-ink-3">{k.replace(/_/g, ' ')}</td>
                    <td className="max-w-[12rem] break-words px-3 py-1.5 text-ink">{show(f?.value)}</td>
                    <td className="px-3 py-1.5"><ConfBar value={f?.confidence} /></td>
                    <td className="px-3 py-1.5"><Badge>{f?.source?.method || 'n/a'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Service quantities" subtitle="Requested vs completed vs billed" bodyClassName="p-0">
          <SimpleTable
            rows={Object.entries(qty).map(([k, v]) => ({ id: k, service: k === 'sd_box' ? 'Safe deposit box' : k === 'lock' ? 'Dual-custody lock' : k, ...v }))}
            columns={[
              { key: 'service', label: 'Service' },
              { key: 'requested', label: 'Requested', render: (r) => show(r.requested) },
              { key: 'completed', label: 'Completed', render: (r) => (r.completed && typeof r.completed === 'object' && 'qty' in r.completed
                ? `${show(r.completed.qty)}${r.completed.action ? ` ${r.completed.action}` : ''}` : show(r.completed)) },
              { key: 'billed', label: 'Billed', render: (r) => show(r.billed) },
            ]}
          />
          {c.notes_analysis?.rationale && <p className="border-t border-line px-4 py-3 text-xs text-ink-2">{c.notes_analysis.rationale} <span className="text-ink-3">({c.notes_analysis.method})</span></p>}
        </Card>
        <Card title="Invoice line items" bodyClassName="p-0">
          <SimpleTable
            rows={c.invoice?.line_items || []}
            columns={[
              { key: 'item', label: 'Item' },
              { key: 'service_code', label: 'Service', render: (r) => (
                <span title={r.match?.reason || ''}>
                  <code className="font-mono text-2xs">{r.match?.applied === false ? `OTHER (AI suggests ${r.match.suggested})` : r.service_code}</code>
                  {r.match && <Badge variant={r.match.applied === false ? 'warn' : 'accent'} className="ml-1.5 normal-case">AI {pct(r.match.confidence)}</Badge>}
                </span>
              ) },
              { key: 'qty', label: 'Qty', render: (r) => show(r.qty?.value) },
              { key: 'unit_rate', label: 'Unit rate', render: (r) => show(r.unit_rate?.value) },
              { key: 'amount', label: 'Amount', render: (r) => show(r.amount?.value) },
            ]}
          />
        </Card>
      </div>

      {c.trace?.length > 0 && (
        <Card title="How the agent processed this case" subtitle="Steps that ran, from the case trace">
          <AgentGraph trace={c.trace} />
        </Card>
      )}

      <Card title="Checks" subtitle={`${(c.checks || []).filter((x) => x.status === 'PASS').length} of ${(c.checks || []).length} passed`}>
        <ChecksList checks={c.checks} />
      </Card>

      {c.counterfactuals && <WhatWouldPass counterfactuals={c.counterfactuals} />}

      {c.cost && <CaseCostCard cost={c.cost} />}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {[['work_order_record', 'Work order record'], ['supplier', 'Supplier'], ['contract', 'Contract'], ['rate_card', 'Rate card'], ['approval', 'Approval'], ['accounting', 'Accounting']].map(([k, t]) => (
          <Card key={k} title={t}><KV data={linked[k]} /></Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Payment request"
          subtitle={c.sap_submission ? `SAP ${c.sap_submission.id}: ${c.sap_submission.status}` : 'Not submitted to SAP'}
          action={prettyJson && (
            <Button size="xs" variant="secondary" onClick={() => { navigator.clipboard?.writeText(prettyJson); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <Check /> : <Copy />} Copy
            </Button>
          )}
        >
          {prettyJson ? <pre className="max-h-96 overflow-auto rounded bg-subtle p-3 font-mono text-2xs text-ink">{prettyJson}</pre> : <div className="text-xs text-ink-3">No payment request was created for this case.</div>}
        </Card>
        <Card
          title="Email notifications"
          subtitle={
            (c.notifications?.length || 0) > 0
              ? `${c.notifications.length} notification record(s)`
              : c.exception_email
                ? `Recorded ${fmtTime(c.exception_email.sent_at)}`
                : 'Policy-driven notifications for review, discrepancies, payment readiness, and failures'
          }
        >
          {(() => {
            const list = c.notifications?.length
              ? c.notifications
              : c.exception_email
                ? [{
                    id: c.exception_email.notification_id || c.exception_email.id,
                    event_type: c.exception_email.kind || 'discrepancy_or_missing_info',
                    reason: c.exception_email.reason || 'Case exception notification',
                    delivery_mode: c.exception_email.delivery_mode || 'mock',
                    is_test: Boolean(c.exception_email.is_test),
                    to: [].concat(c.exception_email.to || []).filter(Boolean),
                    cc: [].concat(c.exception_email.cc || []).filter(Boolean),
                    subject: c.exception_email.subject,
                    body_preview: c.exception_email.body,
                    status: c.exception_email.status || 'sent',
                    last_error: c.exception_email.last_error,
                    sent_at: c.exception_email.sent_at,
                    updated_at: c.exception_email.sent_at,
                    attempts: 1,
                    max_attempts: 3,
                  }]
                : [];
            const defaultEvent =
              c.classification === 'Authorised'
                ? (c.status === 'pending_approval' ? 'human_review_required' : 'authorised_payment_ready')
                : c.classification === 'Need Review'
                  ? 'human_review_required'
                  : 'discrepancy_or_missing_info';
            return (
              <div className="space-y-4">
                {list.length === 0 ? (
                  <div className="text-xs text-ink-3">No notifications recorded for this case yet.</div>
                ) : (
                  <div className="space-y-3">
                    {list.map((n) => (
                      <div key={n.id} className="space-y-2 rounded-md border border-line bg-subtle/50 p-3 text-xs">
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
                            {canAct && <RetryButton notification={n} onRetry={retryNotif} busy={retryingId === n.id} />}
                          </div>
                        </div>
                        {n.reason && <div><span className="text-ink-3">Why:</span> <span className="text-ink-2">{n.reason}</span></div>}
                        <div>
                          <span className="text-ink-3">To:</span>{' '}
                          {n.to?.length ? <span className="text-ink">{n.to.join(', ')}</span> : <span className="text-warn">No configured recipients</span>}
                          {n.cc?.length > 0 && <span className="ml-3 text-ink-3">Cc: <span className="text-ink-2">{n.cc.join(', ')}</span></span>}
                        </div>
                        {n.last_error && (
                          <div className="rounded border border-danger/30 bg-danger-soft px-2.5 py-1.5 text-danger">
                            {n.last_error}
                          </div>
                        )}
                        <div className="font-medium text-ink">{n.subject}</div>
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface p-2.5 font-sans text-ink-2">{n.body_preview}</pre>
                      </div>
                    ))}
                  </div>
                )}
                {canAct && (
                  <NotificationPreviewPanel
                    caseId={c.id}
                    defaultEvent={defaultEvent}
                    onSent={load}
                  />
                )}
              </div>
            );
          })()}
        </Card>
      </div>

      <Card title="Audit trail">
        <ol className="space-y-2 border-l border-line pl-4">
          {timeline.map((t, i) => (
            <li key={i} className="text-xs">
              <div className="flex items-center gap-2"><span className="font-medium text-ink">{t.title}</span>{t.status && <Badge variant={t.status === 'override' ? 'accent' : t.status === 'error' ? 'danger' : 'neutral'}>{t.status}</Badge>}<span className="text-ink-3">{fmtTime(t.ts)}</span></div>
              <div className="text-ink-2">{t.text}</div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
