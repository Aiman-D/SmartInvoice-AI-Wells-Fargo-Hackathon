import React, { useEffect, useRef, useState } from 'react';
import { Bot, Wrench, ShieldAlert, Copy, Check, Play, Pencil, Send, Eye, RefreshCw, AlertTriangle } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/States';
import { SimpleTable, fmtTime } from './shared';
import { DeliveryModeBadge, NotifStatusBadge } from './NotificationWidgets';
import { PolicyCitations } from './PolicyCitations';
import { fmtUsd, fmtSec } from './CostPanel';

const money = (v) => (v === null || v === undefined ? 'n/a' : `$${Number(v).toFixed(2)}`);

// Review agent: plans read-only tool calls, then recommends an action. A person still decides below.
export function ReviewAgentPanel({ caseId, investigation, canRun, onDone, onError }) {
  const [result, setResult] = useState(investigation || null);
  const [shown, setShown] = useState(investigation ? investigation.steps.length : 0);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(null);
  const [sendError, setSendError] = useState('');
  const [isTestDraft, setIsTestDraft] = useState(false);
  const [draftPreview, setDraftPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const syncedRef = useRef('');
  const timer = useRef(null);

  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => {
    if (!busy && investigation) {
      setResult(investigation);
      setShown(investigation.steps.length);
    }
  }, [investigation, busy]);

  useEffect(() => {
    if (!result) return;
    const key = `${caseId}|${result.ts || ''}|${result.recommendation_label || ''}|${result.vendor_message || ''}`;
    if (syncedRef.current !== key) {
      syncedRef.current = key;
      setSubject(`Invoice ${caseId}: ${result.recommendation_label || ''}`);
      setDraftBody(result.vendor_message || '');
    }
  }, [result, caseId]);

  const run = async () => {
    setBusy(true);
    setShown(0);
    setResult(null);
    setEditing(false);
    setSent(null);
    setSendError('');
    syncedRef.current = '';
    try {
      const r = await invoiceApi.investigate(caseId);
      setResult(r);
      // Reveal the steps one by one so the reasoning is easy to follow in a demo.
      let n = 0;
      clearInterval(timer.current);
      timer.current = setInterval(() => {
        n += 1;
        setShown(n);
        if (n >= r.steps.length) {
          clearInterval(timer.current);
          setBusy(false);
          onDone?.();
        }
      }, 450);
      if (!r.steps.length) setBusy(false);
    } catch (e) {
      setBusy(false);
      onError?.(e);
    }
  };

  const previewDraft = async (nextTest = isTestDraft) => {
    setPreviewBusy(true);
    setSendError('');
    try {
      const p = await invoiceApi.previewNotification({
        event_type: 'review_agent_draft',
        case_id: caseId,
        is_test: nextTest,
        subject: subject.trim(),
        body: draftBody.trim(),
      });
      setDraftPreview(p);
    } catch (e) {
      setSendError(e.message || 'Failed to preview draft.');
    } finally {
      setPreviewBusy(false);
    }
  };

  const sendDraft = async () => {
    setSending(true);
    setSendError('');
    try {
      const res = await invoiceApi.sendDraft(caseId, subject.trim(), draftBody.trim(), {
        is_test: isTestDraft,
        preview_confirmed: true,
      });
      setSent(res);
      if (res.status === 'sent') setEditing(false);
      onDone?.();
    } catch (e) {
      setSendError(e.status === 403 ? 'Only approvers can send drafts to the vendor.' : e.message || 'Failed to send draft.');
    } finally {
      setSending(false);
    }
  };

  const retryDraft = async () => {
    if (!sent?.notification_id) return;
    setSending(true);
    setSendError('');
    try {
      const res = await invoiceApi.retryNotification(sent.notification_id);
      setSent({
        ...sent,
        status: res.status,
        delivery_mode: res.delivery_mode,
        is_test: res.is_test,
        last_error: res.last_error,
        mail_id: res.provider_message_id || res.id,
        to: (res.to || []).join(', '),
      });
      onDone?.();
    } catch (e) {
      setSendError(e.message || 'Retry failed.');
    } finally {
      setSending(false);
    }
  };

  const done = result && shown >= result.steps.length && !busy;

  return (
    <Card
      title="Review agent"
      subtitle="Investigates the case with read-only tools and recommends what to do. It cannot approve or pay."
      action={canRun && (
        <Button size="sm" onClick={run} loading={busy}>
          <Play /> {result ? 'Investigate again' : 'Investigate'}
        </Button>
      )}
    >
      {!result && !busy && (
        <p className="text-xs text-ink-3">
          {canRun ? 'Run the agent to get a recommendation with the evidence behind it.' : 'An approver can run the review agent on this case.'}
        </p>
      )}
      {busy && !result && <p className="text-xs text-ink-3">Agent is planning…</p>}

      {result && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
            <Bot className="h-4 w-4 text-accent" />
            <span>Planner: <span className="font-medium text-ink">{result.planner}</span></span>
            {result.ts && <span>· {fmtTime(result.ts)}</span>}
            {result.requested_by && <span>· run by {result.requested_by}</span>}
          </div>

          <ol className="space-y-2">
            {result.steps.slice(0, shown).map((s) => (
              <li key={s.n} className="rounded-md border border-line bg-subtle px-3 py-2 text-xs">
                <div className="text-ink-2"><span className="font-medium text-ink">Step {s.n}.</span> {s.thought}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-ink-3">
                  <Wrench className="h-3.5 w-3.5" />
                  <code className="rounded bg-surface px-1 font-mono text-ink">{s.tool}({s.args?.field || s.args?.query ? `"${s.args.field || s.args.query}"` : ''})</code>
                  <span>→ {s.result}</span>
                </div>
              </li>
            ))}
          </ol>

          {done && (
            <>
              <div className="rounded-lg border border-accent/30 bg-accent-soft px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-accent-ink">Recommendation</span>
                  <span className="text-sm font-semibold text-ink">{result.recommendation_label}</span>
                  {result.supported_amount !== null && result.supported_amount !== undefined && (
                    <span className="text-xs text-ink-2">
                      Evidence supports <span className="font-semibold text-ink">{money(result.supported_amount)}</span> of {money(result.billed)} billed
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm text-ink">{result.summary}</p>
                <p className="mt-2 text-2xs text-ink-3">{result.note}</p>
              </div>
              {result.cost && (
                <p className="text-2xs text-ink-3 tabular">
                  {`Agent run: ${result.cost.llm_calls ?? 0} model ${(result.cost.llm_calls ?? 0) === 1 ? 'call' : 'calls'} · ${((result.cost.input_tokens ?? 0) + (result.cost.output_tokens ?? 0)).toLocaleString()} tokens · ${fmtUsd(result.cost.usd)} · ${fmtSec(result.cost.total_ms)}`}
                </p>
              )}

              <PolicyCitations citations={result.citations} note={result.citation_note} />

              {result.guardrail && (
                <div className="flex gap-2 rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> <span><span className="font-medium">Guardrail:</span> {result.guardrail}</span>
                </div>
              )}

              {result.amount_lines?.length > 0 && (
                <div className="rounded-md border border-line">
                  <SimpleTable
                    columns={[
                      { key: 'service', label: 'Service' },
                      { key: 'requested', label: 'Requested' },
                      { key: 'completed', label: 'Completed' },
                      { key: 'billed', label: 'Billed' },
                      { key: 'supported_qty', label: 'Supported' },
                      { key: 'rate', label: 'Rate', render: (r) => money(r.rate) },
                      { key: 'amount', label: 'Amount', render: (r) => money(r.amount) },
                    ]}
                    rows={result.amount_lines}
                  />
                  <div className="border-t border-line px-3 py-1.5 text-2xs text-ink-3">{result.amount_basis}</div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">Draft message to the vendor</span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={sending || !!sent}
                      onClick={() => setEditing((v) => !v)}
                    >
                      <Pencil /> {editing ? 'Done' : 'Edit'}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        navigator.clipboard?.writeText(draftBody);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                    >
                      {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                </div>
                {result.vendor_message_review && (
                  <details className="text-2xs text-ink-3">
                    <summary className="cursor-pointer">{result.vendor_message_review.note}</summary>
                    <ul className="mt-1 space-y-0.5 pl-3">
                      {(result.vendor_message_review.rounds || []).map((r) => (
                        <li key={r.n}>
                          Round {r.n} ({r.by}): {r.passed ? 'passed' : r.problems.join(' ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {editing ? (
                  <div className="space-y-2">
                    <div>
                      <label htmlFor={`draft-subject-${caseId}`} className="mb-1 block text-2xs font-medium text-ink-3">
                        Subject
                      </label>
                      <input
                        id={`draft-subject-${caseId}`}
                        type="text"
                        maxLength={200}
                        value={subject}
                        disabled={sending || !!sent}
                        onChange={(e) => setSubject(e.target.value)}
                        className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                      />
                    </div>
                    <div>
                      <label htmlFor={`draft-body-${caseId}`} className="mb-1 block text-2xs font-medium text-ink-3">
                        Message
                      </label>
                      <textarea
                        id={`draft-body-${caseId}`}
                        rows={6}
                        maxLength={4000}
                        value={draftBody}
                        disabled={sending || !!sent}
                        onChange={(e) => setDraftBody(e.target.value)}
                        className="w-full rounded-md border border-line-strong bg-surface p-3 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                      />
                    </div>
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap rounded-md border border-line bg-subtle p-3 text-xs text-ink-2">{draftBody}</pre>
                )}
                {draftPreview && (
                  <div className="space-y-1.5 rounded-md border border-line bg-subtle/70 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <DeliveryModeBadge mode={draftPreview.delivery_mode} isTest={draftPreview.is_test} />
                      <span className="text-ink-3">Provider: {draftPreview.provider}</span>
                    </div>
                    <div><span className="text-ink-3">Why:</span> {draftPreview.reason}</div>
                    <div>
                      <span className="text-ink-3">Intended recipient:</span>{' '}
                      {draftPreview.intended_recipients?.length ? draftPreview.intended_recipients.join(', ') : <span className="text-warn">None configured</span>}
                    </div>
                    {draftPreview.configuration_issues?.length > 0 && (
                      <div className="text-warn">{draftPreview.configuration_issues.join(' ')}</div>
                    )}
                  </div>
                )}
                {sendError && <ErrorBanner message={sendError} />}
                {sent && sent.status === 'sent' && (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-ok/30 bg-ok-soft px-3 py-2 text-xs text-ok">
                    <Check className="h-4 w-4 shrink-0" />
                    <DeliveryModeBadge mode={sent.delivery_mode} isTest={sent.is_test} />
                    <span>
                      Sent as <span className="font-mono font-medium">{sent.mail_id}</span> to {sent.to} by {sent.sent_by}
                      {sent.edited && <span className="ml-1 text-ink-2">(edited by approver)</span>}
                    </span>
                  </div>
                )}
                {sent && sent.status !== 'sent' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="flex items-center gap-2 font-medium">
                          <NotifStatusBadge status={sent.status} />
                          <span>Email was not sent</span>
                        </div>
                        {sent.last_error && <div className="mt-0.5 text-2xs">{sent.last_error}</div>}
                      </div>
                    </div>
                    {sent.notification_id && ['failed', 'not_configured'].includes(sent.status) && (
                      <Button size="xs" variant="secondary" loading={sending} onClick={retryDraft}>
                        <RefreshCw /> Retry
                      </Button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-2">
                    <input
                      type="checkbox"
                      checked={isTestDraft}
                      disabled={sending || sent?.status === 'sent'}
                      onChange={(e) => { setIsTestDraft(e.target.checked); setDraftPreview(null); }}
                    />
                    <span>Send as test email ([TEST])</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={previewBusy}
                      disabled={sending || !subject.trim() || !draftBody.trim()}
                      onClick={() => previewDraft()}
                    >
                      <Eye /> Preview
                    </Button>
                    <Button
                      size="sm"
                      loading={sending}
                      disabled={sending || sent?.status === 'sent' || !subject.trim() || !draftBody.trim()}
                      onClick={sendDraft}
                    >
                      <Send /> {isTestDraft ? 'Send test draft' : 'Send this draft'}
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
