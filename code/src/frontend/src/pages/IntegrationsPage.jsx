import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Save, Pencil, Eye, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi, vendorLink } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { SimpleTable, BackendRequired, useBackendReady, fmtTime } from '../components/invoice/shared';
import { McpCard } from '../components/invoice/McpCard';
import { NotifStatusBadge, DeliveryModeBadge, NotificationPreviewPanel, RetryButton, eventLabel } from '../components/invoice/NotificationWidgets';

// Make http(s) links in an email body clickable (the vendor reply link).
const linkify = (text) =>
  text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part)
      ? <a key={i} href={vendorLink(part)} target="_blank" rel="noreferrer" className="text-accent underline">{part}</a>
      : part
  );

const TABS = ['Email notifications', 'Mock mailbox', 'SAP outbox', 'Master data'];
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function parseEmailList(raw, label) {
  const parts = String(raw || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  for (const addr of parts) {
    if (!EMAIL_RE.test(addr)) {
      return { list: null, error: `Invalid email address in ${label}: "${addr}". Use commas or semicolons to separate multiple addresses.` };
    }
  }
  return { list: [...new Set(parts)], error: '' };
}

function MockMailComposer({ existingMails = [], onSent }) {
  const [mode, setMode] = useState(existingMails.length > 0 ? 'existing' : 'new');
  const [selectedId, setSelectedId] = useState(existingMails[0]?.id || '');
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState(existingMails[0]?.subject || 'Mock vendor notification');
  const [body, setBody] = useState(existingMails[0]?.body || 'Please review the attached invoice details.');
  const [showPreview, setShowPreview] = useState(existingMails.length > 0);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadExisting = (mailId) => {
    const found = existingMails.find((m) => m.id === mailId);
    setSelectedId(mailId);
    setSent(null);
    setError('');
    if (found) {
      setSubject(found.subject || '');
      setBody(found.body || '');
      setShowPreview(true);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setSent(null);
    setError('');
    if (nextMode === 'existing') {
      const targetId = (selectedId && existingMails.some((m) => m.id === selectedId))
        ? selectedId
        : (existingMails[0]?.id || '');
      if (targetId) loadExisting(targetId);
      else setShowPreview(false);
    } else {
      setSubject('');
      setBody('');
      setShowPreview(false);
    }
  };

  useEffect(() => {
    if (mode === 'existing' && !selectedId && existingMails.length > 0) {
      loadExisting(existingMails[0].id);
    }
  }, [existingMails, mode, selectedId]);

  const validateAll = () => {
    const t = parseEmailList(to, 'To / Vendor email');
    if (t.error) return { error: t.error };
    const c = parseEmailList(cc, 'CC');
    if (c.error) return { error: c.error };
    const b = parseEmailList(bcc, 'BCC');
    if (b.error) return { error: b.error };
    if (!subject.trim()) return { error: 'Subject is required.' };
    if (!body.trim()) return { error: 'Message body is required.' };
    return { to: t.list.join(', '), toList: t.list, cc: c.list, bcc: b.list, error: '' };
  };

  const handlePreview = () => {
    setSent(null);
    const v = validateAll();
    if (v.error) {
      setError(v.error);
      setShowPreview(false);
      return;
    }
    setError('');
    setShowPreview((cur) => !cur);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    setSent(null);
    const v = validateAll();
    if (v.error) {
      setError(v.error);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const selectedMail = mode === 'existing' ? existingMails.find((m) => m.id === selectedId) : null;
      const res = await invoiceApi.sendMockEmail({
        to: v.to,
        cc: v.cc,
        bcc: v.bcc,
        subject: subject.trim(),
        body: body.trim(),
        ...(selectedMail?.case_id ? { case_id: selectedMail.case_id } : {}),
      });
      setSent(res);
      setShowPreview(false);
      onSent?.();
    } catch (err) {
      setError(err.message || 'Failed to record mock email.');
    } finally {
      setBusy(false);
    }
  };

  const parsedPreview = showPreview ? validateAll() : null;

  return (
    <form onSubmit={handleSend} className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink-2">Email source:</span>
        <button
          type="button"
          onClick={() => switchMode('existing')}
          className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
            mode === 'existing'
              ? 'border-accent bg-accent-soft text-accent-ink'
              : 'border-line-strong bg-surface text-ink-2 hover:text-ink'
          }`}
        >
          Use an existing mock email
        </button>
        <button
          type="button"
          onClick={() => switchMode('new')}
          className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
            mode === 'new'
              ? 'border-accent bg-accent-soft text-accent-ink'
              : 'border-line-strong bg-surface text-ink-2 hover:text-ink'
          }`}
        >
          Create a new email
        </button>
      </div>

      {mode === 'existing' && (
        <div>
          <label htmlFor="mock-existing-select" className="mb-1 block font-medium text-ink-2">Select existing mock email</label>
          {existingMails.length > 0 ? (
            <select
              id="mock-existing-select"
              value={selectedId}
              onChange={(e) => loadExisting(e.target.value)}
              className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink"
            >
              {existingMails.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}{m.case_id ? ` (${m.case_id})` : ''} — {m.subject || '(no subject)'}
                </option>
              ))}
            </select>
          ) : (
            <div className="rounded-md border border-line bg-subtle px-3 py-2 text-ink-3">
              No existing mock emails created yet. Switch to "Create a new email" or process a case first.
            </div>
          )}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label htmlFor="mock-to" className="mb-1 block font-medium text-ink-2">To / Vendor email (optional)</label>
          <input
            id="mock-to"
            type="text"
            value={to}
            onChange={(e) => { setTo(e.target.value); setError(''); }}
            placeholder="vendor@example.com"
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink"
          />
        </div>
        <div>
          <label htmlFor="mock-cc" className="mb-1 block font-medium text-ink-2">CC (optional)</label>
          <input
            id="mock-cc"
            type="text"
            value={cc}
            onChange={(e) => { setCc(e.target.value); setError(''); }}
            placeholder="cc1@example.com, cc2@example.com"
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink"
          />
        </div>
        <div>
          <label htmlFor="mock-bcc" className="mb-1 block font-medium text-ink-2">BCC (optional)</label>
          <input
            id="mock-bcc"
            type="text"
            value={bcc}
            onChange={(e) => { setBcc(e.target.value); setError(''); }}
            placeholder="bcc1@example.com; bcc2@example.com"
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink"
          />
        </div>
      </div>
      <div className="text-2xs text-ink-3">Separate multiple CC or BCC addresses with commas (,) or semicolons (;). All recipient fields are optional and used as entered.</div>
      <div className="space-y-3">
        <div>
          <label htmlFor="mock-subject" className="mb-1 block font-medium text-ink-2">Subject</label>
          <input
            id="mock-subject"
            type="text"
            value={subject}
            onChange={(e) => { setSubject(e.target.value); setError(''); }}
            placeholder="Enter email subject"
            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink"
          />
        </div>
        <div>
          <label htmlFor="mock-body" className="mb-1 block font-medium text-ink-2">Message</label>
          <textarea
            id="mock-body"
            rows={4}
            value={body}
            onChange={(e) => { setBody(e.target.value); setError(''); }}
            placeholder="Write email body..."
            className="w-full rounded-md border border-line-strong bg-surface p-2.5 text-xs text-ink"
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {showPreview && parsedPreview && !parsedPreview.error && (
        <div className="space-y-1 rounded-md border border-line bg-subtle/70 p-3">
          <div className="flex items-center gap-2">
            <Badge variant="neutral">Mock email preview</Badge>
          </div>
          <div><span className="text-ink-3">To / Vendor email:</span> {parsedPreview.to || <span className="text-ink-3">(none)</span>}</div>
          <div><span className="text-ink-3">CC:</span> {parsedPreview.cc.length ? parsedPreview.cc.join(', ') : <span className="text-ink-3">(none)</span>}</div>
          <div><span className="text-ink-3">BCC:</span> {parsedPreview.bcc.length ? parsedPreview.bcc.join(', ') : <span className="text-ink-3">(none)</span>}</div>
          <div><span className="text-ink-3">Subject:</span> <span className="font-medium text-ink">{subject.trim()}</span></div>
          <pre className="mt-1 whitespace-pre-wrap rounded bg-surface p-2 font-sans text-ink-2">{body.trim()}</pre>
        </div>
      )}

      {sent && (
        <div className="flex items-center gap-2 rounded-md border border-ok/30 bg-ok-soft px-3 py-2 text-ok">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Mock email <span className="font-mono font-medium">{sent.id}</span> recorded{sent.to ? ` for ${sent.to}` : ''}.</span>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" size="xs" variant="secondary" onClick={handlePreview}>
          <Eye /> {showPreview ? 'Hide preview' : 'Preview'}
        </Button>
        <Button type="submit" size="xs" loading={busy}>
          <Send /> Send mock email
        </Button>
      </div>
    </form>
  );
}

const asList = (x) => (Array.isArray(x) ? x : x ? Object.values(x).find(Array.isArray) || [] : []);
const flat = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v ?? '');
const autoCols = (rows) =>
  Object.keys(rows[0] || {}).slice(0, 8).map((k) => ({ key: k, label: k.replace(/_/g, ' '), render: (r) => String(flat(r[k])).slice(0, 120) }));

export function IntegrationsPage() {
  const { activeRole, addToast } = useApp();
  const { ready } = useBackendReady();
  const [tab, setTab] = useState(TABS[0]);
  const [data, setData] = useState({});
  const [error, setError] = useState('');
  const [retryingId, setRetryingId] = useState('');
  const [editEvent, setEditEvent] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [editRecipients, setEditRecipients] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    setError('');
    try {
      const [mail, sap, sup, con, ctc, app, notifs, cfg] = await Promise.all([
        invoiceApi.mailbox(),
        invoiceApi.sapPayments(),
        invoiceApi.suppliers(),
        invoiceApi.contracts(),
        invoiceApi.contacts(),
        invoiceApi.approvalMatrix(),
        invoiceApi.notifications().catch(() => []),
        invoiceApi.notificationConfig().catch(() => null),
      ]);
      setData({
        mail: asList(mail),
        sap: asList(sap),
        sup: asList(sup).length ? asList(sup) : sup ? [sup] : [],
        con: asList(con),
        ctc: asList(ctc),
        app: asList(app),
        notifs: asList(notifs),
        cfg,
      });
    } catch (e) {
      setError(e.message);
    }
  }, [ready]);

  useEffect(() => { load(); }, [load, tab]);

  const retry = async (id) => {
    setRetryingId(id);
    try {
      const res = await invoiceApi.retryNotification(id);
      addToast(res.status === 'sent' ? `Notification ${id} sent.` : `Retry status: ${res.status}`, res.status === 'sent' ? 'success' : 'warning');
      await load();
    } catch (e) {
      addToast(e.message || 'Retry failed.', 'error');
    } finally {
      setRetryingId('');
    }
  };

  const startEditPolicy = (row) => {
    setEditEvent(row.event_type);
    setEditEnabled(row.enabled);
    setEditRecipients((row.recipients || []).join(', '));
  };

  const savePolicy = async (e) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const recipients = editRecipients.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
      await invoiceApi.updateNotificationPolicy(editEvent, editEnabled, recipients);
      addToast(`Policy updated for ${eventLabel(editEvent)}`, 'success');
      setEditEvent('');
      await load();
    } catch (err) {
      addToast(err.message || 'Failed to update policy.', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const table = (rows, empty) => <SimpleTable rows={rows} columns={autoCols(rows)} empty={empty} />;
  const cfg = data.cfg;
  const isAdmin = activeRole === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Integrations"
        title="Email, SAP & Master data"
        description="Real email notification delivery, configurable event policy, mock mailbox testing, SAP outbox, and reference master data."
        actions={<Button size="sm" variant="secondary" onClick={load}><RefreshCw /> Refresh</Button>}
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} />}
          <div className="flex gap-1 border-b border-line">
            {TABS.map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-accent font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>{t}</button>
            ))}
          </div>

          {tab === 'Email notifications' && (
            <div className="space-y-6">
              {cfg && (
                <Card title="Provider & delivery status" subtitle="Credentials live in .env and are never displayed or committed.">
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={cfg.credentials_configured ? 'ok' : 'warn'} dot>
                        Provider: {cfg.provider}
                      </Badge>
                      <Badge variant={cfg.live_enabled ? 'accent' : 'neutral'}>
                        Live sending: {cfg.live_enabled ? 'Enabled' : 'Preview-only (disabled)'}
                      </Badge>
                      {cfg.from_address && <span className="text-ink-2">From: <span className="font-mono text-ink">{cfg.from_address}</span></span>}
                      {cfg.smtp_host && <span className="text-ink-2">SMTP: <span className="font-mono text-ink">{cfg.smtp_host}:{cfg.smtp_port}</span></span>}
                    </div>
                    {cfg.configuration_issues?.length > 0 ? (
                      <div className="flex items-start gap-2 rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-warn">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <div className="font-medium">Email configuration incomplete</div>
                          <ul className="mt-0.5 list-disc pl-4">
                            {cfg.configuration_issues.map((iss, i) => <li key={i}>{iss}</li>)}
                          </ul>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-ok">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Provider credentials look ready.</span>
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {cfg?.policy && (
                <Card title="Notification policy" subtitle="Only configured recipients receive notifications for each event; invoice text emails are never used." bodyClassName="p-0">
                  <SimpleTable
                    rows={cfg.policy.map((p) => ({ ...p, id: p.event_type }))}
                    columns={[
                      { key: 'label', label: 'Event', render: (r) => <div><div className="font-medium text-ink">{r.label}</div><div className="text-2xs text-ink-3">{r.description}</div></div> },
                      { key: 'enabled', label: 'Policy', render: (r) => <Badge variant={r.enabled ? 'ok' : 'neutral'} dot>{r.enabled ? 'Enabled' : 'Disabled'}</Badge> },
                      { key: 'recipients', label: 'Configured recipients', render: (r) => r.recipients?.length ? <span className="font-mono text-2xs">{r.recipients.join(', ')}</span> : <span className="text-warn">None configured</span> },
                      { key: 'actions', label: '', render: (r) => isAdmin && (
                        <Button size="xs" variant="secondary" onClick={() => startEditPolicy(r)}><Pencil /> Edit</Button>
                      ) },
                    ]}
                  />
                  {editEvent && (
                    <form onSubmit={savePolicy} className="border-t border-line bg-subtle/60 p-4 text-xs space-y-3">
                      <div className="font-medium text-ink">Update policy: {eventLabel(editEvent)}</div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5">
                          <input type="checkbox" checked={editEnabled} onChange={(e) => setEditEnabled(e.target.checked)} />
                          <span>Enabled</span>
                        </label>
                        <input
                          value={editRecipients}
                          onChange={(e) => setEditRecipients(e.target.value)}
                          placeholder="Comma-separated configured recipient emails"
                          className="h-8 min-w-[20rem] flex-1 rounded-md border border-line-strong bg-surface px-2.5 text-xs"
                        />
                        <Button size="xs" type="submit" loading={savingPolicy}><Save /> Save</Button>
                        <Button size="xs" variant="secondary" type="button" onClick={() => setEditEvent('')}>Cancel</Button>
                      </div>
                    </form>
                  )}
                </Card>
              )}

              <Card title="Preview & send test email" subtitle="Always preview before enabling live sending; test emails carry [TEST].">
                <NotificationPreviewPanel onSent={load} />
              </Card>

              <Card title="Delivery log" subtitle="Notification status, reason, mode (Test vs Live), failures, and safe retries." bodyClassName="p-0">
                <SimpleTable
                  rows={data.notifs || []}
                  empty="No notification deliveries recorded yet."
                  columns={[
                    { key: 'created_at', label: 'Time', render: (r) => fmtTime(r.sent_at || r.updated_at || r.created_at) },
                    { key: 'event_type', label: 'Event & why', render: (r) => (
                      <div className="max-w-xs">
                        <div className="font-medium text-ink">{eventLabel(r.event_type)}{r.case_id ? ` · ${r.case_id}` : ''}</div>
                        <div className="text-2xs text-ink-3">{r.reason}</div>
                      </div>
                    ) },
                    { key: 'delivery_mode', label: 'Mode', render: (r) => <DeliveryModeBadge mode={r.delivery_mode} isTest={r.is_test} /> },
                    { key: 'to', label: 'Recipients', render: (r) => r.to?.length ? r.to.join(', ') : <span className="text-warn">None</span> },
                    { key: 'status', label: 'Status', render: (r) => (
                      <div className="space-y-1">
                        <NotifStatusBadge status={r.status} />
                        {r.last_error && <div className="max-w-xs text-2xs text-danger">{r.last_error}</div>}
                      </div>
                    ) },
                    { key: 'attempts', label: 'Attempts', render: (r) => `${r.attempts ?? 0}/${r.max_attempts ?? 3}` },
                    { key: 'retry', label: '', render: (r) => <RetryButton notification={r} onRetry={retry} busy={retryingId === r.id} /> },
                  ]}
                />
              </Card>
            </div>
          )}

          {tab === 'Mock mailbox' && (
            <div className="space-y-6">
              <Card title="Send mock email" subtitle="Use an existing mock email or create a new one, with optional To / Vendor email, CC, and BCC recipients.">
                <MockMailComposer existingMails={data.mail || []} onSent={load} />
              </Card>
              <Card title="Mailbox" subtitle="Confirmed sent emails (both offline mock runs and delivered SMTP/Resend emails)." bodyClassName="p-0">
                <SimpleTable
                  rows={data.mail || []}
                  empty="No emails sent yet."
                  columns={[
                    { key: 'sent_at', label: 'Sent', render: (r) => fmtTime(r.sent_at) },
                    { key: 'case_id', label: 'Case', render: (r) => r.case_id || '—' },
                    { key: 'to', label: 'To', render: (r) => [].concat(r.to || '').filter(Boolean).join(', ') || '—' },
                    { key: 'cc', label: 'CC', render: (r) => (r.cc || []).join(', ') || '—' },
                    { key: 'bcc', label: 'BCC', render: (r) => (r.bcc || []).join(', ') || '—' },
                    { key: 'subject', label: 'Subject' },
                    { key: 'body', label: 'Body', render: (r) => <pre className="max-w-lg whitespace-pre-wrap font-sans">{linkify(String(r.body || '').slice(0, 800))}</pre> },
                  ]}
                />
              </Card>
            </div>
          )}
          {tab === 'SAP outbox' && <Card bodyClassName="p-0">{table(data.sap || [], 'No payment requests submitted yet.')}</Card>}
          {tab === 'Master data' && (
            <div className="space-y-4">
              <Card title="Suppliers" bodyClassName="p-0">{table(data.sup || [], 'None')}</Card>
              <Card title="Contracts" bodyClassName="p-0">{table(data.con || [], 'None')}</Card>
              <Card title="Approval matrix" bodyClassName="p-0">{table(data.app || [], 'None')}</Card>
              <Card title="Contacts" bodyClassName="p-0">{table(data.ctc || [], 'None')}</Card>
            </div>
          )}
        </>
      )}
      <McpCard />
    </div>
  );
}
