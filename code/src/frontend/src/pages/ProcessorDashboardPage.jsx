import React, { useEffect, useState, useCallback } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw, FilePlus2, ShieldAlert, ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { ResetDemoButton } from '../components/invoice/ResetDemoButton';
import { ReasonCell } from '../components/invoice/Verdict';
import { VendorSpendCard } from '../components/invoice/VendorSpend';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ErrorBanner } from '../components/ui/States';
import { ClassBadge, StatusBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, pct, fmtTime, CLASSES } from '../components/invoice/shared';

const BAR_COLORS = {
  Authorised: 'bg-ok',
  'Work not done': 'bg-ink-3',
  Dispute: 'bg-danger',
  'Need Review': 'bg-warn',
};

export function ProcessorDashboardPage() {
  const prefersReducedMotion = useReducedMotion();
  const { setActiveTab, user, roleConfig } = useApp();
  const { ready } = useBackendReady();

  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [samplesCount, setSamplesCount] = useState(0);
  const [filter, setFilter] = useState('mine');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c, s] = await Promise.all([
        invoiceApi.dashboard(),
        invoiceApi.cases(),
        invoiceApi.samples().catch(() => []),
      ]);
      setDash(d);
      setCases(Array.isArray(c) ? c : []);
      setSamplesCount(Array.isArray(s) ? s.length : 0);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const mySubmissions = user?.email
    ? cases.filter((c) => (c.prepared_by || '').toLowerCase() === user.email.toLowerCase())
    : [];
  const followUpCases = cases.filter((c) => ['exception', 'pending_approval'].includes(c.status));
  const authorisedCount = dash?.by_classification?.Authorised || 0;
  const total = dash?.total || 0;
  const byClass = dash?.by_classification || {};

  useEffect(() => {
    if (cases.length > 0 && mySubmissions.length === 0 && filter === 'mine') {
      setFilter('all');
    }
  }, [cases.length, mySubmissions.length, filter]);

  const rows = filter === 'mine' ? mySubmissions : filter === 'followup' ? followUpCases : cases;
  const firstName = (user?.name || 'Processor').split(' ')[0];

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      {/* Editorial Workspace Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow">{roleConfig.portalTitle}{user?.org ? ` · ${user.org}` : ''}</p>
          <h1 className="font-editorial mt-1 text-2xl tracking-tight text-ink sm:text-3xl">
            Welcome, {firstName}
          </h1>
          <p className="mt-1 text-xs text-ink-2">{roleConfig.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={load} loading={loading} disabled={!ready}>
            <RefreshCw /> Refresh
          </Button>
          <ResetDemoButton disabled={!ready} onDone={load} onError={setError} />
          <Button size="sm" onClick={() => setActiveTab('invoice-process')}>
            <FilePlus2 /> Process invoice
          </Button>
        </div>
      </div>

      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={load} />}

          {/* 4 Processor KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">My submissions</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{mySubmissions.length}</div>
              <p className="mt-1 text-2xs text-ink-3">of {total} total workspace cases</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Straight-through</span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular text-ink">{pct(dash?.stp_rate)}</span>
                <span className="inline-flex items-center gap-1 text-2xs text-ok"><CheckCircle2 className="h-3 w-3" /> {authorisedCount} authorised</span>
              </div>
              <p className="mt-1 text-2xs text-ink-3">Cleared without manual hold</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('invoice-exceptions')}
              className="rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong"
            >
              <span className="text-xs text-ink-3">Needs follow-up</span>
              <div className={`mt-1.5 text-2xl font-semibold tabular ${followUpCases.length ? 'text-warn' : 'text-ink'}`}>
                {followUpCases.length}
              </div>
              <p className="mt-1 inline-flex items-center gap-1 text-2xs text-accent">
                Open exception queue <ArrowRight className="h-3 w-3" />
              </p>
            </button>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Avg extraction confidence</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{pct(dash?.avg_confidence)}</div>
              <p className="mt-1 inline-flex items-center gap-1 text-2xs text-ink-3">
                <Clock className="h-3 w-3" /> {samplesCount} sample pairs ready
              </p>
            </div>
          </div>

          {/* Action Strip + Classification Mix */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Quick actions" subtitle="Intake and validation tools">
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('invoice-process')}
                  className="flex w-full items-center justify-between rounded-lg border border-line bg-subtle/50 px-3.5 py-2.5 text-left transition-colors hover:bg-subtle"
                >
                  <div className="flex items-center gap-2.5">
                    <FilePlus2 className="h-4 w-4 text-accent" />
                    <div>
                      <div className="text-xs font-medium text-ink">Upload invoice &amp; work order</div>
                      <div className="text-2xs text-ink-3">Run extraction and deterministic checks</div>
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-ink-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('invoice-attack')}
                  className="flex w-full items-center justify-between rounded-lg border border-line bg-subtle/50 px-3.5 py-2.5 text-left transition-colors hover:bg-subtle"
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="h-4 w-4 text-ink-2" />
                    <div>
                      <div className="text-xs font-medium text-ink">Test guardrail defences</div>
                      <div className="text-2xs text-ink-3">Simulate prompt-injection notes</div>
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-ink-3" />
                </button>
              </div>
            </Card>

            <div className="lg:col-span-2">
              <Card title="Classification breakdown" subtitle="Outcome distribution across processed invoices">
                <div className="space-y-3">
                  {CLASSES.map((c) => {
                    const count = byClass[c] || 0;
                    const width = total ? (count / total) * 100 : 0;
                    return (
                      <div key={c} className="flex items-center gap-3 text-xs">
                        <div className="w-28 text-ink-2">{c}</div>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-subtle">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${BAR_COLORS[c] || 'bg-accent'}`}
                            style={{ width: `${width}%` }}
                          />
                        </div>
                        <div className="w-10 text-right font-mono text-ink">{count}</div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          </div>

          {/* Vendor spending from the analysed invoices; refreshes with the dashboard */}
          {dash && <VendorSpendCard view="processor" refreshKey={dash} />}

          {/* Unified Submissions Table */}
          <Card
            title={filter === 'mine' ? 'My submissions' : filter === 'followup' ? 'Cases needing follow-up' : 'Recent workspace cases'}
            subtitle="Click any row to inspect extraction citations and checks"
            action={
              <div className="inline-flex rounded-md border border-line bg-subtle p-0.5 text-xs">
                {[
                  { id: 'mine', label: `Mine (${mySubmissions.length})` },
                  { id: 'followup', label: `Follow-up (${followUpCases.length})` },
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
              rows={rows.slice(0, 12)}
              onRowClick={(r) => openCase(setActiveTab, r.id)}
              empty={
                filter === 'mine'
                  ? 'You have not submitted any invoices yet. Click Process invoice to begin.'
                  : 'No matching cases.'
              }
              columns={[
                { key: 'id', label: 'Case', render: (r) => <span className="whitespace-nowrap font-medium">{r.id}</span> },
                { key: 'wo', label: 'Work order', render: (r) => <span className="whitespace-nowrap">{r.work_order?.fields?.wo_number?.value ?? '—'}</span> },
                { key: 'classification', label: 'Result', render: (r) => <ClassBadge value={r.classification} /> },
                { key: 'confidence', label: 'Confidence', render: (r) => <ConfBar value={r.confidence} /> },
                { key: 'why', label: 'Reason', render: (r) => <ReasonCell c={r} /> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
                { key: 'updated', label: 'Updated', render: (r) => <span className="whitespace-nowrap text-xs text-ink-3">{fmtTime(r.updated_at)}</span> },
              ]}
            />
          </Card>
        </>
      )}
    </motion.div>
  );
}
