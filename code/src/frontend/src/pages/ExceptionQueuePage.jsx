import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { ReasonCell } from '../components/invoice/Verdict';
import { ClassBadge, StatusBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, duplicateOf, CLASSES } from '../components/invoice/shared';

export function ExceptionQueuePage() {
  const { setActiveTab } = useApp();
  const { ready } = useBackendReady();
  const [cases, setCases] = useState([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setCases(await invoiceApi.cases());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const rows = cases
    .filter((c) => ['exception', 'pending_approval'].includes(c.status))
    .filter((c) => !filter || c.classification === filter)
    .sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0));

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Human review"
        title="Exception queue"
        description="Cases the agent would not auto-submit, lowest confidence first."
        actions={
          <>
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 rounded-md border border-line-strong bg-surface px-2 text-xs">
              <option value="">All classifications</option>
              {CLASSES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <Button variant="secondary" size="sm" onClick={load} loading={loading} disabled={!ready}><RefreshCw /> Refresh</Button>
          </>
        }
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={load} />}
          <Card bodyClassName="p-0">
            <SimpleTable
              rows={rows}
              onRowClick={(r) => openCase(setActiveTab, r.id)}
              empty="The queue is empty."
              columns={[
                { key: 'id', label: 'Case', render: (r) => <span className="whitespace-nowrap font-medium">{r.id}</span> },
                { key: 'wo', label: 'Work order', render: (r) => <span className="whitespace-nowrap">{r.work_order?.fields?.wo_number?.value ?? ''}</span> },
                { key: 'classification', label: 'Result', render: (r) => <ClassBadge value={r.classification} /> },
                { key: 'confidence', label: 'Confidence', render: (r) => <ConfBar value={r.confidence} /> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
                { key: 'why', label: 'Reason', render: (r) => {
                  const d = duplicateOf(r);
                  return d.length ? <span><Badge variant="warn" className="normal-case">Duplicate of {d[0]}</Badge> The same invoice file was already submitted.</span> : <ReasonCell c={r} />;
                } },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
