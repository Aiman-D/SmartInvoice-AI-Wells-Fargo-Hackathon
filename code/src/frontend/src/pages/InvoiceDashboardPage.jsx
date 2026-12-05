import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, FilePlus2, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { ReasonCell } from '../components/invoice/Verdict';
import { Card, StatCard, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ErrorBanner } from '../components/ui/States';
import { ApproverLearning } from '../components/invoice/ApproverLearning';
import { VendorRiskCard } from '../components/invoice/VendorRisk';
import { ClassBadge, StatusBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, pct, fmtTime, CLASSES } from '../components/invoice/shared';

export function InvoiceDashboardPage() {
  const { setActiveTab, activeRole, addToast } = useApp();
  const [clearing, setClearing] = useState(false);
  const { ready } = useBackendReady();
  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c] = await Promise.all([invoiceApi.dashboard(), invoiceApi.cases()]);
      setDash(d);
      setCases(c);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const clearCases = async () => {
    if (!window.confirm('Delete all cases for a fresh demo? The audit log is kept. This cannot be undone.')) return;
    setClearing(true);
    try {
      const r = await invoiceApi.resetCases();
      addToast(`Cleared ${r.cleared} cases`, 'success');
      await load();
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setClearing(false);
    }
  };

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    load();
  }, [load]);

  const byClass = dash?.by_classification || {};
  const total = dash?.total || 0;
  const colors = { Authorised: 'bg-ok', 'Work not done': 'bg-ink-3', Dispute: 'bg-danger', 'Need Review': 'bg-warn' };

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Accounts payable"
        title="Invoice processing"
        description="Every invoice is extracted, validated against work order, contract and approval rules, then routed to SAP or a human."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={refresh} loading={loading} disabled={!ready}><RefreshCw /> Refresh</Button>
            <OutcomeButton disabled={!ready} onError={setError} onDone={() => { load(); setRefreshKey((k) => k + 1); }} />
            {activeRole === 'admin' && (
              <Button variant="secondary" size="sm" loading={clearing} disabled={!ready} onClick={clearCases}
                title="Admin: delete all cases for a fresh demo. The audit log is kept.">
                <Trash2 /> Clear cases
              </Button>
            )}
            <Button size="sm" onClick={() => setActiveTab('invoice-process')}><FilePlus2 /> Process invoice</Button>
          </>
        }
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={refresh} />}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <StatCard label="Cases" value={total} />
            <StatCard label="Straight-through rate" value={pct(dash?.stp_rate)} />
            <StatCard label="Exception queue" value={dash?.exception_queue ?? 0} tone={dash?.exception_queue ? 'danger' : undefined} />
            <StatCard label="Avg confidence" value={pct(dash?.avg_confidence)} />
            <StatCard label="Est. hours saved" value={dash?.hours_saved_estimate ?? 0} />
          </div>
          <Card title="Classification breakdown">
            <div className="space-y-2.5">
              {CLASSES.map((c) => (
                <div key={c} className="flex items-center gap-3 text-xs">
                  <div className="w-28 text-ink-2">{c}</div>
                  <div className="h-2.5 flex-1 overflow-hidden rounded bg-subtle">
                    <div className={`h-full ${colors[c]}`} style={{ width: `${total ? ((byClass[c] || 0) / total) * 100 : 0}%` }} />
                  </div>
                  <div className="w-8 text-right tabular text-ink">{byClass[c] || 0}</div>
                </div>
              ))}
            </div>
          </Card>
          {dash?.learning && (
            <ApproverLearning learning={dash.learning} onOpenCase={(id) => openCase(setActiveTab, id)} />
          )}
          <VendorRiskCard refreshKey={refreshKey} />
          <Card title="Recent cases" bodyClassName="p-0">
            <SimpleTable
              rows={cases.slice(0, 10)}
              onRowClick={(r) => openCase(setActiveTab, r.id)}
              empty="No cases yet. Process an invoice to get started."
              columns={[
                { key: 'id', label: 'Case', render: (r) => <span className="whitespace-nowrap font-medium">{r.id}</span> },
                { key: 'wo', label: 'Work order', render: (r) => <span className="whitespace-nowrap">{r.work_order?.fields?.wo_number?.value ?? ''}</span> },
                { key: 'classification', label: 'Result', render: (r) => <ClassBadge value={r.classification} /> },
                { key: 'why', label: 'Reason', render: (r) => <ReasonCell c={r} /> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
