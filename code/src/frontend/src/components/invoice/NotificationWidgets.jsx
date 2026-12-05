import React, { useState } from 'react';
import { Eye, Send, FlaskConical, AlertTriangle, RefreshCw, CheckCircle2 } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/States';

export const EVENT_OPTIONS = [
  { value: 'human_review_required', label: 'Human review required' },
  { value: 'discrepancy_or_missing_info', label: 'Discrepancy / missing info' },
  { value: 'authorised_payment_ready', label: 'Authorised payment ready' },
  { value: 'processing_failed', label: 'Processing failed' },
  { value: 'review_agent_draft', label: 'Review agent draft' },
];

export function eventLabel(eventType) {
  return EVENT_OPTIONS.find((e) => e.value === eventType)?.label || String(eventType || 'Notification').replace(/_/g, ' ');
}

export function NotifStatusBadge({ status }) {
  const map = {
    sent: { variant: 'ok', label: 'Sent' },
    pending: { variant: 'info', label: 'Pending' },
    failed: { variant: 'danger', label: 'Failed' },
    not_configured: { variant: 'warn', label: 'Not configured' },
    skipped_policy: { variant: 'neutral', label: 'Skipped (policy)' },
  };
  const cfg = map[status] || { variant: 'neutral', label: status || 'Unknown' };
  return <Badge variant={cfg.variant} dot>{cfg.label}</Badge>;
}

export function DeliveryModeBadge({ mode, isTest }) {
  if (mode === 'mock') return <Badge variant="neutral">Mock (offline test)</Badge>;
  if (isTest || mode === 'test') return <Badge variant="info">Test email</Badge>;
  if (mode === 'live') return <Badge variant="accent">Live email</Badge>;
  return <Badge variant="warn">Preview only</Badge>;
}

export function NotificationPreviewPanel({ caseId = null, defaultEvent = 'human_review_required', onSent }) {
  const [eventType, setEventType] = useState(defaultEvent);
  const [isTest, setIsTest] = useState(true);
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const loadPreview = async (nextEvent = eventType, nextIsTest = isTest) => {
    setBusy(true);
    setError('');
    setResult(null);
    setConfirmed(false);
    try {
      const p = await invoiceApi.previewNotification({
        event_type: nextEvent,
        ...(caseId ? { case_id: caseId } : {}),
        is_test: nextIsTest,
      });
      setPreview(p);
    } catch (e) {
      setError(e.message || 'Failed to build preview.');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!preview) return;
    setSending(true);
    setError('');
    setResult(null);
    try {
      const res = isTest
        ? await invoiceApi.sendTestNotification({
            event_type: eventType,
            ...(caseId ? { case_id: caseId } : {}),
            to: preview.intended_recipients,
            subject: preview.subject,
            body: preview.body,
          })
        : await invoiceApi.sendLiveNotification({
            event_type: eventType,
            ...(caseId ? { case_id: caseId } : {}),
            to: preview.intended_recipients,
            subject: preview.subject,
            body: preview.body,
            preview_confirmed: confirmed,
          });
      setResult(res);
      onSent?.(res);
    } catch (e) {
      setError(e.message || 'Failed to send notification.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-line bg-subtle/60 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-ink">Preview & send notification</div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Notification event"
            value={eventType}
            onChange={(e) => { setEventType(e.target.value); setPreview(null); setResult(null); }}
            className="h-8 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink"
          >
            {EVENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs">
            <input
              type="checkbox"
              checked={isTest}
              onChange={(e) => { setIsTest(e.target.checked); setPreview(null); setConfirmed(false); setResult(null); }}
            />
            <span>Test email ([TEST])</span>
          </label>
          <Button size="xs" variant="secondary" loading={busy} onClick={() => loadPreview()}>
            <Eye /> Preview
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {preview && (
        <div className="space-y-2.5 rounded-md border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <DeliveryModeBadge mode={preview.delivery_mode} isTest={preview.is_test} />
            <Badge variant="neutral">Provider: {preview.provider}</Badge>
            <Badge variant={preview.policy_enabled ? 'ok' : 'neutral'}>
              Policy: {preview.policy_enabled ? 'Enabled' : 'Disabled'}
            </Badge>
          </div>
          <div>
            <span className="text-ink-3">Why triggered:</span>{' '}
            <span className="text-ink">{preview.reason}</span>
          </div>
          <div>
            <span className="text-ink-3">Intended recipients:</span>{' '}
            {preview.intended_recipients?.length
              ? <span className="font-medium text-ink">{preview.intended_recipients.join(', ')}</span>
              : <span className="font-medium text-warn">None configured</span>}
          </div>
          {preview.configuration_issues?.length > 0 && (
            <div className="flex gap-2 rounded border border-warn/30 bg-warn-soft px-2.5 py-2 text-warn">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <div className="font-medium">Configuration required before sending</div>
                <ul className="mt-0.5 list-disc pl-4">
                  {preview.configuration_issues.map((iss, i) => <li key={i}>{iss}</li>)}
                </ul>
              </div>
            </div>
          )}
          <div>
            <div className="text-ink-3">Subject preview</div>
            <div className="mt-0.5 font-medium text-ink">{preview.subject}</div>
          </div>
          <div>
            <div className="text-ink-3">Message preview</div>
            <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-subtle p-2.5 font-sans text-ink-2">{preview.body}</pre>
          </div>
          {!isTest && preview.ready_to_send && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>I reviewed the recipient and preview and confirm sending a live email.</span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button
              size="xs"
              loading={sending}
              disabled={sending || !preview.ready_to_send || (!isTest && !confirmed)}
              onClick={send}
            >
              {isTest ? <FlaskConical /> : <Send />}
              {isTest ? 'Send test email' : 'Send live email'}
            </Button>
          </div>
        </div>
      )}

      {result && (
        <div className={`flex items-start gap-2 rounded-md border px-3 py-2 ${
          result.status === 'sent' ? 'border-ok/30 bg-ok-soft text-ok'
            : result.status === 'not_configured' ? 'border-warn/30 bg-warn-soft text-warn'
              : 'border-danger/30 bg-danger-soft text-danger'
        }`}>
          {result.status === 'sent' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          <div>
            <div className="font-medium">
              {result.id}: {result.status} ({result.delivery_mode})
            </div>
            {result.last_error && <div className="mt-0.5 text-2xs">{result.last_error}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

export function RetryButton({ notification, onRetry, busy }) {
  const canRetry = ['failed', 'not_configured'].includes(notification?.status)
    && (notification.attempts || 0) < (notification.max_attempts || 3);
  if (!canRetry) return null;
  return (
    <Button size="xs" variant="secondary" loading={busy} onClick={() => onRetry(notification.id)}>
      <RefreshCw /> Retry
    </Button>
  );
}

