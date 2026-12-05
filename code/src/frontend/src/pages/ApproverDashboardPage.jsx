import React, { useEffect, useState, useCallback } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw, AlertOctagon, FilePlus2, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { ResetDemoButton } from '../components/invoice/ResetDemoButton';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { ReasonCell } from '../components/invoice/Verdict';
import { ApproverLearning } from '../components/invoice/ApproverLearning';
import { VendorRiskCard } from '../components/invoice/VendorRisk';
import { VendorSpendCard } from '../components/invoice/VendorSpend';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ErrorBanner } from '../components/ui/States';
import { ClassBadge, StatusBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, pct, fmtTime } from '../components/invoice/shared';

function formatMoney(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0);
}

export function ApproverDashboardPage() {
  const prefersReducedMotion = useReducedMotion();
  const { setActiveTab, user, roleConfig } = useApp();
  const { ready } = useBackendReady();

  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c] = await Promise.all([invoiceApi.dashboard(), invoiceApi.cases()]);
      setDash(d);
      setCases(Array.isArray(c) ? c : []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    load();
  }, [load]);

  const pendingCases = cases
    .filter((c) => ['exception', 'pending_approval'].includes(c.status))
    .sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0));

  const heldExposure = pendingCases.reduce((sum, c) => {
    const val = Number(c.invoice?.fields?.total?.value);
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);

  const decidedCases = cases.filter((c) => ['submitted_to_sap', 'approved', 'rejected'].includes(c.status));
  const activeRows = filter === 'pending' ? pendingCases : filter === 'decided' ? decidedCases : cases;
  const firstName = (user?.name || 'Approver').split(' ')[0];

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      {/* Editorial Approver Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow">{roleConfig.portalTitle}{user?.org ? ` · ${user.org}` : ''}</p>
          <h1 className="font-editorial mt-1 text-2xl tracking-tight text-ink sm:text-3xl">
            Approver Queue · {firstName}
          </h1>
          <p className="mt-1 text-xs text-ink-2">{roleConfig.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={refresh} loading={loading} disabled={!ready}>
            <RefreshCw /> Refresh
          </Button>
          <ResetDemoButton disabled={!ready} onDone={refresh} onError={setError} />
          <OutcomeButton disabled={!ready} onError={setError} onDone={refresh} />
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-process')}>
            <FilePlus2 /> Process invoice
          </Button>
          <Button size="sm" onClick={() => setActiveTab('invoice-exceptions')}>
            <AlertOctagon /> Review queue ({pendingCases.length})
          </Button>
        </div>
      </div>

      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={refresh} />}

          {/* 4 Approver KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className="rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong"
            >
              <span className="text-xs text-ink-3">Awaiting decision</span>
              <div className={`mt-1.5 text-2xl font-semibold tabular ${pendingCases.length ? 'text-danger' : 'text-ink'}`}>
                {pendingCases.length}
              </div>
              <p className="mt-1 inline-flex items-center gap-1 text-2xs text-ink-3">
                Lowest confidence prioritised <ArrowRight className="h-3 w-3" />
              </p>
            </button>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Held invoice exposure</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{formatMoney(heldExposure)}</div>
              <p className="mt-1 text-2xs text-ink-3">Blocked pending human sign-off</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Approver agreement</span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular text-ink">{pct(dash?.learning?.agreement_rate)}</span>
                <span className="inline-flex items-center gap-1 text-2xs text-ok"><CheckCircle2 className="h-3 w-3" /> {dash?.learning?.decided ?? 0} decided</span>
              </div>
              <p className="mt-1 text-2xs text-ink-3">Alignment with deterministic verdict</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Straight-through rate</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{pct(dash?.stp_rate)}</div>
              <p className="mt-1 text-2xs text-ink-3">{dash?.hours_saved_estimate ?? 0} est. hours saved</p>
            </div>
          </div>

          {/* Primary Decision Table */}
          <Card
            title={filter === 'pending' ? 'Priority approval queue' : filter === 'decided' ? 'Completed decisions' : 'All cases'}
            subtitle="Open a case to inspect evidence, ask the vendor, or approve / reject payment"
            action={
              <div className="inline-flex rounded-md border border-line bg-subtle p-0.5 text-xs">
                {[
                  { id: 'pending', label: `Pending (${pendingCases.length})` },
                  { id: 'decided', label: `Decided (${decidedCases.length})` },
                  { id: 'all', label: `All (${cases.length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      filter === tab.id ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
            bodyClassName="p-0"
          >
            <SimpleTable
              rows={activeRows.slice(0, 12)}
              onRowClick={(r) => openCase(setActiveTab, r.id)}
              empty={filter === 'pending' ? 'All held invoices have been reviewed.' : 'No cases in this view.'}
              columns={[
                { key: 'id', label: 'Case', render: (r) => <span className="whitespace-nowrap font-medium">{r.id}</span> },
                { key: 'wo', label: 'Work order', render: (r) => <span className="whitespace-nowrap">{r.work_order?.fields?.wo_number?.value ?? '—'}</span> },
                { key: 'amount', label: 'Billed', render: (r) => <span className="font-mono text-xs">{r.invoice?.fields?.total?.value != null ? formatMoney(Number(r.invoice.fields.total.value)) : '—'}</span> },
                { key: 'classification', label: 'Result', render: (r) => <ClassBadge value={r.classification} /> },
                { key: 'confidence', label: 'Confidence', render: (r) => <ConfBar value={r.confidence} /> },
                { key: 'why', label: 'Reason', render: (r) => <ReasonCell c={r} /> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
                { key: 'updated', label: 'Updated', render: (r) => <span className="whitespace-nowrap text-xs text-ink-3">{fmtTime(r.updated_at)}</span> },
              ]}
            />
          </Card>

          {/* Vendor Spending, Vendor Risk & Approver Learning */}
          <VendorSpendCard view="approver" refreshKey={refreshKey} />
          <VendorRiskCard refreshKey={refreshKey} />
          {dash?.learning && (
            <ApproverLearning learning={dash.learning} onOpenCase={(id) => openCase(setActiveTab, id)} />
          )}
        </>
      )}
    </motion.div>
  );
}
