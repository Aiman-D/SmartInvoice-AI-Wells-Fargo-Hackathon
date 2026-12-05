import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { Card, StatCard, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { useJob, JobProgress } from '../components/invoice/useJob';
import { ClassBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, pct, CLASSES } from '../components/invoice/shared';

export function EvaluationPage() {
  const { setActiveTab } = useApp();
  const { ready } = useBackendReady();
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setLoading(true);
    setError('');
    try {
      setRes(await invoiceApi.batch());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  const bench = useJob();
  const bm = bench.job?.result?.metrics || bench.job?.result || null;
  const byScenario = Object.entries(bm?.by_scenario || {}).map(([name, v]) => ({ id: name, name, ...v }));
  const conf = res?.metrics?.confusion || {};

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Quality"
        title="Evaluation"
        description="Run the agent on all 20 sample pairs and compare against the expected classification."
        actions={
          <>
            <Button size="sm" onClick={run} loading={loading} disabled={!ready}><Play /> Run all 20 samples</Button>
            <OutcomeButton disabled={!ready} label="Download outcome.xlsx" onError={setError} />
          </>
        }
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} />}
          {res && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard label="Accuracy" value={pct(res.metrics?.accuracy)} />
                <StatCard label="Straight-through rate" value={pct(res.metrics?.stp_rate)} />
                <StatCard label="Samples" value={res.rows?.length ?? 0} />
                <StatCard label="Matches" value={(res.rows || []).filter((r) => r.match).length} />
              </div>
              <Card title="Confusion matrix" subtitle="Rows: expected. Columns: predicted.">
                <table className="text-xs">
                  <thead>
                    <tr><th />{CLASSES.map((c) => <th key={c} className="px-3 py-1 font-medium text-ink-3">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {CLASSES.map((e) => (
                      <tr key={e}>
                        <td className="pr-3 font-medium text-ink-3">{e}</td>
                        {CLASSES.map((p) => {
                          const n = conf[e]?.[p] || 0;
                          return (
                            <td key={p} className={`px-3 py-2 text-center tabular ${n ? (e === p ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger') : 'text-ink-3'}`}>{n}</td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <Card title="Results" bodyClassName="p-0">
                <SimpleTable
                  rows={res.rows || []}
                  onRowClick={(r) => r.case_id && openCase(setActiveTab, r.case_id)}
                  columns={[
                    { key: 'wo', label: 'WO' },
                    { key: 'expected', label: 'Expected', render: (r) => <ClassBadge value={r.expected} /> },
                    { key: 'classification', label: 'Predicted', render: (r) => <ClassBadge value={r.classification} /> },
                    { key: 'match', label: 'Match', render: (r) => <Badge variant={r.match ? 'ok' : 'danger'}>{r.match ? 'yes' : 'no'}</Badge> },
                    { key: 'route', label: 'Route' },
                    { key: 'confidence', label: 'Confidence', render: (r) => <ConfBar value={r.confidence} /> },
                  ]}
                />
              </Card>
            </>
          )}
          {!res && !loading && <div className="text-sm text-ink-3">Press the button to run the evaluation.</div>}
          <Card
            title="Hard-case bench"
            subtitle="Synthetic invoices covering overbilling, duplicates, tax mismatches, bank changes and prompt injection."
            action={<Button size="xs" onClick={() => bench.start({ kind: 'bench', n: 200 })} loading={bench.running}><Play /> Run bench (200)</Button>}
          >
            {bench.error && <ErrorBanner message={bench.error} />}
            <JobProgress job={bench.job} />
            {bm && (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <Badge variant="accent">accuracy {pct(bm.accuracy)}</Badge>
                  <Badge variant="accent">route accuracy {pct(bm.route_accuracy)}</Badge>
                  <Badge variant={bm.unsafe_auto_pay === 0 ? 'ok' : 'danger'} dot>unsafe auto-pay: {bm.unsafe_auto_pay ?? 'n/a'}</Badge>
                  <Badge variant={bm.false_authorised === 0 ? 'ok' : 'danger'} dot>false Authorised: {bm.false_authorised ?? 'n/a'}</Badge>
                  <Badge variant="ok" dot>injection blocked: {bm.injection_blocked ?? 'n/a'}</Badge>
                </div>
                <SimpleTable
                  rows={byScenario}
                  empty="No per-scenario results."
                  columns={[
                    { key: 'name', label: 'Scenario' },
                    { key: 'n', label: 'Cases' },
                    { key: 'correct', label: 'Correct' },
                    { key: 'accuracy', label: 'Accuracy', render: (r) => <ConfBar value={r.accuracy} /> },
                  ]}
                />
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
