import React, { useEffect, useState } from 'react';
import { invoiceApi, vendorLink } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { ErrorBanner } from '../components/ui/States';
import { SimpleTable, BackendRequired, useBackendReady, fmtTime } from '../components/invoice/shared';
import { McpCard } from '../components/invoice/McpCard';

// Make http(s) links in an email body clickable (the vendor reply link).
const linkify = (text) =>
  text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part)
      ? <a key={i} href={vendorLink(part)} target="_blank" rel="noreferrer" className="text-accent underline">{part}</a>
      : part
  );

const TABS = ['Mock mailbox', 'SAP outbox', 'Master data'];
// Accept either a bare list or {items|data|...: []}
const asList = (x) => (Array.isArray(x) ? x : x ? Object.values(x).find(Array.isArray) || [] : []);
const flat = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v ?? '');
const autoCols = (rows) =>
  Object.keys(rows[0] || {}).slice(0, 8).map((k) => ({ key: k, label: k.replace(/_/g, ' '), render: (r) => String(flat(r[k])).slice(0, 120) }));

export function IntegrationsPage() {
  const { ready } = useBackendReady();
  const [tab, setTab] = useState(TABS[0]);
  const [data, setData] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    setError('');
    const load = async () => {
      try {
        const [mail, sap, sup, con, ctc, app] = await Promise.all([
          invoiceApi.mailbox(), invoiceApi.sapPayments(), invoiceApi.suppliers(),
          invoiceApi.contracts(), invoiceApi.contacts(), invoiceApi.approvalMatrix(),
        ]);
        setData({ mail: asList(mail), sap: asList(sap), sup: asList(sup).length ? asList(sup) : sup ? [sup] : [], con: asList(con), ctc: asList(ctc), app: asList(app) });
      } catch (e) {
        setError(e.message);
      }
    };
    load();
  }, [ready, tab]);

  const table = (rows, empty) => <SimpleTable rows={rows} columns={autoCols(rows)} empty={empty} />;

  return (
    <div className="space-y-6">
      <PageHeader meta="Mock integrations" title="Integrations" description="What the agent sent to the mock mailbox and SAP, plus the master data it validates against. Read-only." />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} />}
          <div className="flex gap-1 border-b border-line">
            {TABS.map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-accent font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>{t}</button>
            ))}
          </div>
          {tab === 'Mock mailbox' && (
            <Card bodyClassName="p-0">
              <SimpleTable
                rows={data.mail || []}
                empty="No emails sent yet."
                columns={[
                  { key: 'sent_at', label: 'Sent', render: (r) => fmtTime(r.sent_at) },
                  { key: 'to', label: 'To', render: (r) => [].concat(r.to || '').join(', ') },
                  { key: 'subject', label: 'Subject' },
                  { key: 'body', label: 'Body', render: (r) => <pre className="max-w-lg whitespace-pre-wrap font-sans">{linkify(String(r.body || '').slice(0, 800))}</pre> },
                ]}
              />
            </Card>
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
