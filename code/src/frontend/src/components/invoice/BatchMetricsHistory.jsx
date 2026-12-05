import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/States';
import { SimpleTable, pct, fmtTime } from './shared';

// Admin view of every finished batch job (sample runs and synthetic benches): headline roll-up,
// per-run trends for throughput and p95 latency, and the full run table.

const KINDS = [
  { key: '', label: 'All' },
  { key: 'samples', label: 'Samples' },
  { key: 'bench', label: 'Bench' },
];
const CHART_RUNS = 20;

const num = (v, d = 0) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '—');
const secs = (v) => (typeof v !== 'number' ? '—' : v < 60 ? `${v.toFixed(1)}s` : `${Math.floor(v / 60)}m ${Math.round(v % 60)}s`);

function runTone(r) {
  if (r.status === 'failed') return { variant: 'danger', label: 'failed' };
  if (r.failed) return { variant: 'warn', label: 'partial' };
  return { variant: 'ok', label: 'done' };
}

function Tile({ label, value, note }) {
  return (
    <div className="rounded-lg border border-line bg-subtle/40 px-4 py-3">
      <div className="text-2xs font-medium text-ink-3">{label}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular text-ink">{value}</div>
      {note && <div className="mt-0.5 text-2xs text-ink-3">{note}</div>}
    </div>
  );
}

// One measure per chart (never two y-scales). Runs oldest → newest, left to right; hover a column for details.
function RunBars({ title, runs, field, format }) {
  const [hover, setHover] = useState(null);
  const vals = runs.map((r) => (typeof r[field] === 'number' ? r[field] : null));
  const max = Math.max(0, ...vals.filter((v) => v !== null));
  const latest = [...vals].reverse().find((v) => v !== null);
  const active = hover !== null ? runs[hover] : null;

  return (
    <div className="rounded-lg border border-line p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-ink-2">{title}</span>
        <span className="text-2xs text-ink-3">latest <span className="tabular text-ink">{latest != null ? format(latest) : '—'}</span></span>
      </div>
      <div className="relative mt-3">
        <div className="flex h-28 items-end gap-0.5 border-b border-line" onMouseLeave={() => setHover(null)}>
          {runs.map((r, i) => {
            const v = vals[i];
            const h = v !== null && max > 0 ? Math.max(2, (v / max) * 100) : 0;
            return (
              <div
                key={r.id}
                className="flex h-full flex-1 cursor-default items-end"
                onMouseEnter={() => setHover(i)}
                aria-label={`${r.id}: ${v !== null ? format(v) : 'no data'}`}
              >
                <div
                  className={`w-full rounded-t-[4px] transition-opacity ${r.status === 'failed' ? 'bg-ink-3' : 'bg-accent'} ${hover !== null && hover !== i ? 'opacity-40' : ''}`}
                  style={{ height: `${h}%` }}
                />
              </div>
            );
          })}
        </div>
        {active && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1.5 text-2xs shadow-card"
            style={{ left: `${((hover + 0.5) / runs.length) * 100}%` }}
          >
            <div className="font-medium text-ink">{active.id} · {active.kind}</div>
            <div className="text-ink-2">{title}: <span className="tabular text-ink">{vals[hover] !== null ? format(vals[hover]) : '—'}</span></div>
            <div className="text-ink-3">{fmtTime(active.finished_at)}</div>
          </div>
        )}
        <div className="mt-1 flex justify-between text-2xs text-ink-3">
          <span>older</span>
          <span>max {max ? format(max) : '—'}</span>
          <span>newer</span>
        </div>
      </div>
    </div>
  );
}

export function BatchMetricsHistory({ refreshKey = 0 }) {
  const [kind, setKind] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await invoiceApi.jobHistory(kind, 50));
    } catch (e) {
      setError(e.status === 403 ? 'Batch metrics history is available to Auditor / Admin accounts only.' : e.message);
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const runs = data?.runs || [];
  const s = data?.summary || {};
  const chartRuns = runs.slice(0, CHART_RUNS).reverse();

  return (
    <Card
      title="Batch processing history"
      subtitle="Metrics of every finished batch job, newest first. Kept across restarts."
      action={
        <>
          <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="Filter by job kind">
            {KINDS.map((k) => (
              <button
                key={k.key || 'all'}
                type="button"
                aria-pressed={kind === k.key}
                onClick={() => setKind(k.key)}
                className={`rounded px-2 py-0.5 text-2xs font-medium transition-colors ${kind === k.key ? 'bg-subtle text-ink' : 'text-ink-3 hover:text-ink'}`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <Button size="xs" variant="secondary" onClick={load} loading={loading} aria-label="Refresh batch history">
            <RefreshCw />
          </Button>
        </>
      }
      bodyClassName="p-0"
    >
      {error && <div className="p-5"><ErrorBanner message={error} onRetry={load} /></div>}
      {!error && (
        <>
          <div className="grid grid-cols-2 gap-3 p-5 lg:grid-cols-4">
            <Tile label="Runs" value={num(s.runs)} note={s.runs ? `${pct(s.success_rate)} finished without errors` : 'No batch jobs yet'} />
            <Tile label="Items processed" value={num(s.items_processed)} note={`${num(s.items_failed)} failed`} />
            <Tile label="Avg throughput / min" value={num(s.avg_throughput_per_min, 1)} note={`avg p50 ${num(s.avg_p50_ms)} ms`} />
            <Tile label="Avg p95 latency" value={s.avg_p95_ms != null ? `${num(s.avg_p95_ms)} ms` : '—'} note={`avg accuracy ${pct(s.avg_accuracy)} · ${num(s.input_tokens)} in / ${num(s.output_tokens)} out tokens`} />
          </div>

          {chartRuns.length > 1 && (
            <div className="grid gap-3 px-5 pb-5 lg:grid-cols-2">
              <RunBars title="Throughput / min" runs={chartRuns} field="throughput_per_min" format={(v) => num(v, 1)} />
              <RunBars title="p95 latency (ms)" runs={chartRuns} field="p95_ms" format={(v) => `${num(v)} ms`} />
            </div>
          )}

          <div className="border-t border-line">
            <SimpleTable
              rows={runs}
              empty="No batch jobs have finished yet. Run one from Scale & reliability."
              columns={[
                { key: 'id', label: 'Job', render: (r) => <span className="font-mono text-xs text-ink">{r.id}</span> },
                { key: 'kind', label: 'Kind', render: (r) => <Badge variant={r.kind === 'bench' ? 'info' : 'accent'}>{r.kind}</Badge> },
                { key: 'status', label: 'Status', render: (r) => { const t = runTone(r); return <Badge variant={t.variant} dot>{t.label}</Badge>; } },
                { key: 'items', label: 'Items', render: (r) => <span className="tabular">{r.done ?? 0}/{r.total ?? 0}{r.failed ? <span className="text-danger"> · {r.failed} failed</span> : ''}</span> },
                { key: 'throughput_per_min', label: 'Thru / min', render: (r) => <span className="tabular">{num(r.throughput_per_min, 1)}</span> },
                { key: 'p50_ms', label: 'p50 ms', render: (r) => <span className="tabular">{num(r.p50_ms)}</span> },
                { key: 'p95_ms', label: 'p95 ms', render: (r) => <span className="tabular">{num(r.p95_ms)}</span> },
                { key: 'tokens', label: 'Tokens in / out', render: (r) => (r.input_tokens || r.output_tokens
                  ? <span className="tabular">{num(r.input_tokens)} / {num(r.output_tokens)}</span>
                  : <span className="text-ink-3">—</span>) },
                { key: 'accuracy', label: 'Accuracy', render: (r) => <span className="tabular">{pct(r.accuracy)}</span> },
                { key: 'duration_s', label: 'Duration', render: (r) => <span className="tabular">{secs(r.duration_s)}</span> },
                { key: 'actor', label: 'Started by', render: (r) => <span className="text-ink-2">{r.actor || '—'}</span> },
                { key: 'finished_at', label: 'Finished', render: (r) => <span className="text-ink-3">{fmtTime(r.finished_at)}</span> },
              ]}
            />
          </div>
        </>
      )}
    </Card>
  );
}
