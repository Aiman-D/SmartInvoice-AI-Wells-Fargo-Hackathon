import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card, StatCard } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner, EmptyState } from '../ui/States';
import { SimpleTable } from './shared';

/** Format USD values, keeping 4 decimals for sub-dollar AI token costs. */
export function fmtUsd(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'n/a';
  const n = Number(value);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs < 1) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Format milliseconds as seconds with 1 decimal place. */
export function fmtSec(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return 'n/a';
  return `${(Number(ms) / 1000).toFixed(1)}s`;
}

function fmtMs(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return 'n/a';
  const n = Number(ms);
  const digits = n > 0 && n < 10 && Math.abs(n - Math.round(n)) >= 0.05 ? 1 : 0;
  return `${n.toFixed(digits)} ms`;
}

function fmtPricePerMillion(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'n/a';
  const n = Number(value);
  if (n === 0 || Math.abs(n * 100 - Math.round(n * 100)) < 1e-6) {
    return `$${n.toFixed(2)}`;
  }
  return `$${Number(n.toFixed(4))}`;
}

/** Explains zero tokens / cost: the server has no AI provider (mock), or these cases ran on rules only. */
export function ModelsOffNotice({ provider, cases, calls }) {
  if (provider === 'mock') {
    return (
      <div className="rounded-md border border-warn/30 bg-warn-soft px-3.5 py-2.5 text-xs text-ink">
        <span className="font-medium">AI models are off on this server.</span>{' '}
        <span className="text-ink-2">
          No model API key reached the backend (provider: mock), so every invoice ran on rules only and no tokens were used.
          Pass the keys in when starting it, e.g. <code className="font-mono text-2xs">docker run --env-file .env -p 8000:8000 smartinvoice</code>,
          then process invoices again.
        </span>
      </div>
    );
  }
  if (cases > 0 && !calls) {
    return (
      <p className="text-2xs text-ink-3">
        No model calls in this scope: these invoices ran on rules only (AI was off for them, e.g. a batch run without “Use AI models”).
        AI provider on the server: <code className="font-mono">{provider || 'unknown'}</code>.
      </p>
    );
  }
  return null;
}

function StepLatencyBars({ title, steps, getMs }) {
  if (!steps?.length) return null;
  const maxMs = Math.max(...steps.map((s) => Math.max(0, Number(getMs(s)) || 0)), 0);

  return (
    <div>
      <h4 className="mb-2 text-xs font-medium text-ink">{title}</h4>
      <ul className="space-y-1.5 rounded-md border border-line bg-subtle/40 px-3 py-2.5">
        {steps.map((s, idx) => {
          const ms = Math.max(0, Number(getMs(s)) || 0);
          const widthPct = maxMs > 0 ? Math.min(100, Math.round((ms / maxMs) * 100)) : 0;
          return (
            <li key={`${s.step}-${idx}`} className="grid grid-cols-[minmax(8rem,12rem),1fr,auto] items-center gap-3 text-xs">
              <code className="truncate font-mono text-2xs text-ink" title={s.step}>
                {s.step}
              </code>
              <div className="h-2 overflow-hidden rounded bg-subtle">
                <div className="h-full rounded bg-accent" style={{ width: `${widthPct}%` }} />
              </div>
              <span className="w-16 text-right font-mono text-2xs text-ink-3 tabular">{fmtMs(ms)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Per-invoice cost and latency breakdown card for CaseDetailPage. */
export function CaseCostCard({ cost }) {
  if (!cost) return null;

  const llmCalls = cost.llm_calls ?? 0;
  const llmFailed = cost.llm_failed ?? 0;
  const inTokens = cost.input_tokens ?? 0;
  const outTokens = cost.output_tokens ?? 0;
  const byModel = Array.isArray(cost.by_model) ? cost.by_model : [];
  const steps = Array.isArray(cost.steps) ? cost.steps : [];

  return (
    <Card title="Cost & latency">
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label="Total time"
            value={fmtSec(cost.total_ms)}
            delta={typeof cost.total_ms === 'number' ? fmtMs(cost.total_ms) : undefined}
          />
          <StatCard
            label="Model calls"
            value={llmFailed > 0 ? `${llmCalls} (${llmFailed} retried)` : String(llmCalls)}
            delta={byModel.length > 0 ? `${byModel.length} ${byModel.length === 1 ? 'model' : 'models'}` : undefined}
          />
          <StatCard
            label="Tokens (in / out)"
            value={`${inTokens.toLocaleString()} / ${outTokens.toLocaleString()}`}
            delta={`${(inTokens + outTokens).toLocaleString()} total`}
          />
          <StatCard
            label="Estimated model cost"
            value={fmtUsd(cost.usd)}
            delta={cost.manual_usd !== undefined && cost.manual_usd !== null ? `vs ${fmtUsd(cost.manual_usd)} manual` : undefined}
          />
        </div>

        <StepLatencyBars title="Latency by step" steps={steps} getMs={(s) => s.ms} />

        {byModel.length > 0 && (
          <div>
            <h4 className="mb-2 text-xs font-medium text-ink">By model</h4>
            <div className="rounded-md border border-line">
              <SimpleTable
                rows={byModel.map((m, idx) => ({ ...m, id: `${m.provider || ''}-${m.model || ''}-${idx}` }))}
                columns={[
                  {
                    key: 'model',
                    label: 'Model',
                    render: (r) => (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.provider && <Badge variant="neutral">{r.provider}</Badge>}
                        <code className="font-mono text-2xs text-ink">{r.model}</code>
                      </div>
                    ),
                  },
                  { key: 'calls', label: 'Calls', render: (r) => <span className="tabular">{r.calls ?? 0}</span> },
                  {
                    key: 'tokens',
                    label: 'Tokens (in / out)',
                    render: (r) => (
                      <span className="tabular">
                        {(r.input_tokens ?? 0).toLocaleString()} / {(r.output_tokens ?? 0).toLocaleString()}
                      </span>
                    ),
                  },
                  { key: 'ms', label: 'Latency', render: (r) => <span className="tabular">{fmtMs(r.ms)}</span> },
                  { key: 'usd', label: 'Cost', render: (r) => <span className="tabular">{fmtUsd(r.usd)}</span> },
                ]}
              />
            </div>
          </div>
        )}

        {cost.basis && <p className="text-2xs text-ink-3">{cost.basis}</p>}
      </div>
    </Card>
  );
}

/** Fleet-wide per-invoice cost and latency summary card for ScalePage. */
export function CostSummaryCard({ refreshKey = 0 }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await invoiceApi.cost());
    } catch (e) {
      setError(e.message || 'Failed to load cost summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const priceRows = Object.entries(data?.prices || {}).map(([model, p]) => ({
    id: model,
    model,
    input: p?.input,
    output: p?.output,
  }));
  const monthlyInvoices = data?.monthly_invoices ?? 1500;
  const reviewAgent = data?.review_agent;

  return (
    <Card
      title="Cost per invoice"
      subtitle={data?.invoices ? `Across ${data.invoices.toLocaleString()} processed ${data.invoices === 1 ? 'invoice' : 'invoices'}` : undefined}
      action={
        <Button size="xs" variant="secondary" onClick={load} loading={loading}>
          <RefreshCw /> Refresh
        </Button>
      }
    >
      {data && (
        <div className="mb-4 empty:hidden">
          <ModelsOffNotice provider={data.ai_provider} cases={data.invoices}
            calls={Math.round((data.avg_llm_calls || 0) * (data.invoices || 0))} />
        </div>
      )}
      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading && !data ? (
        <p className="text-xs text-ink-3">Loading cost summary...</p>
      ) : !data || data.invoices === 0 ? (
        <EmptyState
          title="No invoice cost data yet"
          description="Process one or more invoices to see p50/p95 latency, model call counts, and monthly AI vs manual cost projections."
        />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="p50 / p95 latency"
              value={`${fmtSec(data.p50_ms)} / ${fmtSec(data.p95_ms)}`}
              delta={`${fmtMs(data.p50_ms)} / ${fmtMs(data.p95_ms)}`}
            />
            <StatCard
              label="Avg model calls"
              value={typeof data.avg_llm_calls === 'number' ? data.avg_llm_calls.toFixed(1) : 'n/a'}
              delta={typeof data.avg_tokens === 'number' ? `${Math.round(data.avg_tokens).toLocaleString()} avg tokens` : undefined}
            />
            <StatCard
              label="Avg cost / invoice"
              value={fmtUsd(data.avg_usd)}
              delta={data.manual_usd !== undefined && data.manual_usd !== null ? `vs ${fmtUsd(data.manual_usd)} manual · ${fmtUsd(data.total_usd)} total` : undefined}
            />
            <StatCard
              label={`Monthly AI vs manual (${monthlyInvoices.toLocaleString()})`}
              value={fmtUsd(data.monthly_ai_usd)}
              delta={`vs ${fmtUsd(data.monthly_manual_usd)} manual`}
            />
          </div>

          <StepLatencyBars title="Slowest steps" steps={data.slowest_steps} getMs={(s) => s.avg_ms} />

          {reviewAgent && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-subtle/40 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-ink">Review agent</span>
              <div className="flex flex-wrap items-center gap-4 text-ink-2 tabular">
                <span>
                  <span className="text-ink-3">Runs:</span> <span className="font-medium text-ink">{reviewAgent.runs ?? 0}</span>
                </span>
                <span>
                  <span className="text-ink-3">Avg cost:</span> <span className="font-medium text-ink">{fmtUsd(reviewAgent.avg_usd)}</span>
                </span>
                {reviewAgent.avg_ms !== undefined && reviewAgent.avg_ms !== null && (
                  <span>
                    <span className="text-ink-3">Avg latency:</span> <span className="font-medium text-ink">{fmtSec(reviewAgent.avg_ms)}</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {priceRows.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-medium text-ink">Assumed token prices (USD per 1M tokens)</h4>
              <div className="rounded-md border border-line">
                <SimpleTable
                  rows={priceRows}
                  columns={[
                    { key: 'model', label: 'Model', render: (r) => <code className="font-mono text-2xs text-ink">{r.model}</code> },
                    { key: 'input', label: 'Input / 1M', render: (r) => <span className="tabular">{fmtPricePerMillion(r.input)}</span> },
                    { key: 'output', label: 'Output / 1M', render: (r) => <span className="tabular">{fmtPricePerMillion(r.output)}</span> },
                  ]}
                />
              </div>
            </div>
          )}

          {data.basis && <p className="text-2xs text-ink-3">{data.basis}</p>}
        </div>
      )}
    </Card>
  );
}
