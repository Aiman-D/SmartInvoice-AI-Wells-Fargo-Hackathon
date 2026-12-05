import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, StatCard, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ErrorBanner } from '../components/ui/States';
import { Badge } from '../components/ui/Badge';
import { BackendRequired, useBackendReady, pct, fmtTime } from '../components/invoice/shared';
import { useJob, JobProgress } from '../components/invoice/useJob';
import { CostSummaryCard } from '../components/invoice/CostPanel';
import { TokenUsageCard } from '../components/invoice/TokenUsage';

const num = (v, d = 0) => (typeof v === 'number' ? v.toFixed(d) : 'n/a');
const secs = (v) => (typeof v !== 'number' ? '' : v < 60 ? `${v.toFixed(1)} s` : `${Math.floor(v / 60)} min ${Math.round(v % 60)} s`);

// Which run button a job came from, and its human name.
const runKey = (j) => (!j ? '' : j.kind === 'bench' ? `bench-${j.params?.n ?? j.total}` : 'samples');
const runName = (j) => (!j ? '' : j.kind === 'bench'
  ? `Bench ${Number(j.params?.n ?? j.total).toLocaleString()}`
  : `Process ${j.total || 20} samples${j.params?.use_ai ? ' (AI)' : ''}`);

const LastRunTag = () => <Badge variant="accent" className="ml-1.5">Last run</Badge>;

export function ScalePage() {
  const { ready } = useBackendReady();
  const { job, error, start, resume, running } = useJob();
  const [lastRuns, setLastRuns] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [arch, setArch] = useState(null);
  const [missing, setMissing] = useState('');
  const [costRefresh, setCostRefresh] = useState(0);
  const [useAi, setUseAi] = useState(false);
  const [tokenJob, setTokenJob] = useState('');

  const refresh = async () => {
    setCostRefresh((n) => n + 1);
    try { setMetrics(await invoiceApi.opsMetrics()); } catch (e) { setMissing(e.status === 404 ? 'Metrics endpoint not available yet.' : e.message); }
  };
  const loadLast = () =>
    invoiceApi.lastJobs().then((d) => {
      setLastRuns(d);
      setTokenJob((cur) => cur || d?.by_kind?.samples?.id || '');
    }).catch(() => setLastRuns(null));

  useEffect(() => {
    if (!ready) return;
    refresh();
    loadLast();
    invoiceApi.opsArchitecture().then(setArch).catch(() => setArch(null));
    // A job still running on the server (e.g. after a reload) keeps showing its live progress.
    invoiceApi.jobs().then((list) => {
      const live = (Array.isArray(list) ? list : []).find((j) => j.status === 'queued' || j.status === 'running');
      if (live) resume(live);
    }).catch(() => {});
  }, [ready]);
  useEffect(() => {
    if (job?.status !== 'done' && job?.status !== 'failed') return;
    if (job.kind === 'samples') setTokenJob(job.id);
    refresh();
    loadLast();
  }, [job?.status]);

  // Live job while one is on screen; otherwise the last finished run from the saved history.
  const shown = job || lastRuns?.last || null;
  const isLive = Boolean(job);
  const lastKey = runKey(running ? lastRuns?.last : shown);

  const controls = Array.isArray(arch) ? arch : arch?.controls || arch?.scale_controls || [];
  const cache = metrics?.cache || {};

  return (
    <div className="space-y-6">
      <PageHeader meta="Operations" title="Scale & reliability" description="Run batches in parallel, watch throughput and latency, and see the controls that keep the service stable under load." />
      {!ready ? <BackendRequired /> : (
        <>
          {(error || missing) && <ErrorBanner message={error || missing} />}
          <Card title="Run a batch job" subtitle="Jobs run on a worker pool; progress refreshes every second.">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={running} onClick={() => start({ kind: 'samples', use_ai: useAi })}><Play /> Process 20 samples{lastKey === 'samples' && <LastRunTag />}</Button>
              <Button size="sm" variant="secondary" disabled={running} onClick={() => start({ kind: 'bench', n: 200 })}><Play /> Bench 200{lastKey === 'bench-200' && <LastRunTag />}</Button>
              <Button size="sm" variant="secondary" disabled={running} onClick={() => start({ kind: 'bench', n: 1000 })}><Play /> Bench 1,000{lastKey === 'bench-1000' && <LastRunTag />}</Button>
            </div>
            <label className="mt-3 flex w-fit items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={useAi} disabled={running} onChange={(e) => setUseAi(e.target.checked)} className="h-3.5 w-3.5 accent-current" />
              Use AI models for sample batches (meters input / output tokens)
            </label>
            <div className="mt-4"><JobProgress job={job} /></div>
            {job?.kind === 'samples' && (
              <p className="mt-2 text-2xs text-ink-3 tabular">
                Tokens so far: {(job.input_tokens || 0).toLocaleString()} in / {(job.output_tokens || 0).toLocaleString()} out
                {' '}across {(job.llm_calls || 0).toLocaleString()} model calls
              </p>
            )}
          </Card>
          {shown && (
            <div className="-mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <Badge variant={isLive && running ? 'info' : 'accent'} dot>
                {isLive && running ? 'Running now' : isLive ? 'This run' : 'Last run'}
              </Badge>
              <span className="font-medium text-ink">{runName(shown)}</span>
              <span className="font-mono text-2xs">{shown.id}</span>
              {shown.finished_at && <span>· finished {fmtTime(shown.finished_at)}</span>}
              {typeof shown.duration_s === 'number' && <span>· {(shown.done ?? 0).toLocaleString()} items in {secs(shown.duration_s)}</span>}
              {shown.workers ? <span>· {shown.workers} {shown.workers === 1 ? 'worker' : 'workers'}</span> : null}
              {shown.failed ? <span className="text-danger">· {shown.failed} failed</span> : null}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Throughput / min" value={num(shown?.throughput_per_min)} delta={shown ? `${(shown.done ?? 0).toLocaleString()}/${(shown.total ?? 0).toLocaleString()} items` : 'No runs yet'} />
            <StatCard label="p50 latency (ms)" value={num(shown?.p50_ms)} delta={shown ? `per ${shown.kind === 'bench' ? 'synthetic pair' : 'invoice'}` : undefined} />
            <StatCard label="p95 latency (ms)" value={num(shown?.p95_ms)} delta={typeof shown?.accuracy === 'number' ? `accuracy ${pct(shown.accuracy)}` : undefined} />
            <StatCard label="Cache hit rate" value={pct(cache.hit_rate)} delta={cache.entries !== undefined ? `${cache.hits ?? 0} hits, ${cache.misses ?? 0} misses, ${cache.entries} entries` : undefined} />
          </div>
          <TokenUsageCard jobId={tokenJob} refreshKey={costRefresh} />
          <CostSummaryCard refreshKey={costRefresh} />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Metrics snapshot" action={<Button size="xs" variant="secondary" onClick={refresh}>Refresh</Button>}>
              {metrics ? <pre className="max-h-80 overflow-auto rounded bg-subtle p-3 font-mono text-2xs text-ink">{JSON.stringify(metrics, null, 2)}</pre> : <div className="text-xs text-ink-3">No metrics available.</div>}
            </Card>
            <Card title="Scale controls">
              {controls.length ? (
                <ul className="space-y-2 text-xs">
                  {controls.map((c, i) => (
                    <li key={i}>
                      <span className="font-medium text-ink">{typeof c === 'string' ? c : c.name || c.control || c.title}</span>
                      {typeof c === 'object' && <span className="text-ink-2">{c.description ? `: ${c.description}` : c.detail ? `: ${c.detail}` : ''}</span>}
                    </li>
                  ))}
                </ul>
              ) : arch ? <pre className="max-h-80 overflow-auto rounded bg-subtle p-3 font-mono text-2xs text-ink">{JSON.stringify(arch, null, 2)}</pre>
                : <div className="text-xs text-ink-3">Architecture description not available.</div>}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
