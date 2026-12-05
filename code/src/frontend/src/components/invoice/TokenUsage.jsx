import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { invoiceApi } from '../../lib/invoiceApi';
import { useApp } from '../../context/AppContext';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/States';
import { SimpleTable, openCase, fmtTime } from './shared';
import { fmtUsd } from './CostPanel';

// Model input/output tokens: totals, per model, per document and per work order + invoice pair,
// over every case on file or one batch job.

const n = (v) => (typeof v === 'number' ? v.toLocaleString() : '0');
const io = (v) => `${n(v?.input_tokens)} / ${n(v?.output_tokens)}`;

const DOCS = [
  { key: 'invoice', label: 'Invoice', note: 'Extraction, vision read, text screen' },
  { key: 'work_order', label: 'Work order', note: 'Work-order read' },
  { key: 'cross_check', label: 'Cross-check', note: 'Line match and notes, reading both documents' },
  { key: 'other', label: 'Other', note: 'Calls outside a pipeline step, or cases processed before tagging' },
];

function Tile({ label, value, note }) {
  return (
    <div className="rounded-lg border border-line bg-subtle/40 px-4 py-3">
      <div className="text-2xs font-medium text-ink-3">{label}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular text-ink">{value}</div>
      {note && <div className="mt-0.5 text-2xs text-ink-3">{note}</div>}
    </div>
  );
}

const IoCell = ({ v }) =>
  v && (v.input_tokens || v.output_tokens) ? <span className="tabular text-ink">{io(v)}</span> : <span className="text-ink-3">—</span>;

export function TokenUsageCard({ jobId = '', refreshKey = 0 }) {
  const { setActiveTab } = useApp();
  const [scope, setScope] = useState(jobId);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // A newly finished batch on the page becomes the selected scope.
  useEffect(() => { if (jobId) setScope(jobId); }, [jobId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await invoiceApi.tokens(scope));
    } catch (e) {
      setError(e.status === 404 ? 'Token usage endpoint is not available on this backend yet.' : e.message);
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const batches = data?.batches || [];
  const rows = data?.rows || [];
  const models = data?.by_model || [];
  const docs = data?.by_document || {};
  const total = (data?.input_tokens || 0) + (data?.output_tokens || 0);

  return (
    <Card
      title="Model token usage"
      subtitle="Input / output tokens per model, per batch, and for every work order and invoice."
      action={
        <>
          <select
            aria-label="Token usage scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-7 max-w-[16rem] rounded-md border border-line-strong bg-surface px-2 text-xs text-ink"
          >
            <option value="">All processed cases</option>
            {scope && !batches.some((b) => b.job_id === scope) && <option value={scope}>Batch {scope}</option>}
            {batches.map((b) => (
              <option key={b.job_id} value={b.job_id}>
                Batch {b.job_id} · {b.cases} {b.cases === 1 ? 'case' : 'cases'}
              </option>
            ))}
          </select>
          <Button size="xs" variant="secondary" onClick={load} loading={loading} aria-label="Refresh token usage">
            <RefreshCw />
          </Button>
        </>
      }
      bodyClassName="p-0"
    >
      {error ? (
        <div className="p-5"><ErrorBanner message={error} onRetry={load} /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 p-5 lg:grid-cols-4">
            <Tile label="Input tokens" value={n(data?.input_tokens)} note={`${n(total)} total`} />
            <Tile label="Output tokens" value={n(data?.output_tokens)} note={models.length ? `${models.length} ${models.length === 1 ? 'model' : 'models'}` : 'No model calls'} />
            <Tile label="Model calls" value={n(data?.llm_calls)} note={`${n(data?.cases)} ${data?.cases === 1 ? 'case' : 'cases'}`} />
            <Tile label="Estimated model cost" value={fmtUsd(data?.usd ?? 0)} note={data?.cases ? `${fmtUsd((data.usd || 0) / data.cases)} per invoice` : undefined} />
          </div>

          {data && data.cases > 0 && !data.llm_calls && (
            <p className="-mt-2 px-5 pb-4 text-2xs text-ink-3">
              No model calls in this scope: these cases ran on rules only. Turn on “Use AI models” before running a batch to meter tokens.
            </p>
          )}

          <div className="grid gap-5 px-5 pb-5 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-medium text-ink">By model</h4>
              <div className="rounded-md border border-line">
                <SimpleTable
                  rows={models.map((m) => ({ ...m, id: `${m.provider}/${m.model}` }))}
                  empty="No model calls recorded."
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
                    { key: 'calls', label: 'Calls', render: (r) => <span className="tabular">{n(r.calls)}</span> },
                    { key: 'input_tokens', label: 'Input', render: (r) => <span className="tabular">{n(r.input_tokens)}</span> },
                    { key: 'output_tokens', label: 'Output', render: (r) => <span className="tabular">{n(r.output_tokens)}</span> },
                    { key: 'usd', label: 'Cost', render: (r) => <span className="tabular">{fmtUsd(r.usd)}</span> },
                  ]}
                />
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-medium text-ink">By document</h4>
              <div className="rounded-md border border-line">
                <SimpleTable
                  rows={DOCS.filter((d) => d.key !== 'other' || docs.other?.calls).map((d) => ({ ...d, id: d.key, ...(docs[d.key] || {}) }))}
                  columns={[
                    {
                      key: 'label',
                      label: 'Spent on',
                      render: (r) => (
                        <div>
                          <div className="font-medium text-ink">{r.label}</div>
                          <div className="text-2xs text-ink-3">{r.note}</div>
                        </div>
                      ),
                    },
                    { key: 'calls', label: 'Calls', render: (r) => <span className="tabular">{n(r.calls)}</span> },
                    { key: 'input_tokens', label: 'Input', render: (r) => <span className="tabular">{n(r.input_tokens)}</span> },
                    { key: 'output_tokens', label: 'Output', render: (r) => <span className="tabular">{n(r.output_tokens)}</span> },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="border-t border-line">
            <div className="flex items-baseline justify-between px-5 pt-4 pb-2">
              <h4 className="text-xs font-medium text-ink">Per work order &amp; invoice</h4>
              <span className="text-2xs text-ink-3">Tokens shown as input / output · click a row to open the case</span>
            </div>
            <div className="max-h-[28rem] overflow-y-auto">
              <SimpleTable
                rows={rows.map((r) => ({ ...r, id: r.case_id }))}
                empty="No processed invoices in this scope yet."
                onRowClick={(r) => r.case_id && openCase(setActiveTab, r.case_id)}
                columns={[
                  { key: 'wo', label: 'Work order', render: (r) => <span className="font-mono text-xs text-ink">{r.wo || '—'}</span> },
                  { key: 'invoice_number', label: 'Invoice', render: (r) => <span className="font-mono text-xs text-ink-2">{r.invoice_number || '—'}</span> },
                  { key: 'inv', label: 'Invoice tokens', render: (r) => <IoCell v={r.by_document?.invoice} /> },
                  { key: 'wot', label: 'Work order tokens', render: (r) => <IoCell v={r.by_document?.work_order} /> },
                  { key: 'cc', label: 'Cross-check', render: (r) => <IoCell v={r.by_document?.cross_check} /> },
                  { key: 'total', label: 'Total', render: (r) => <span className="tabular font-medium text-ink">{io(r)}</span> },
                  {
                    key: 'models',
                    label: 'Models',
                    render: (r) =>
                      r.models?.length ? (
                        <div className="flex flex-col gap-0.5">
                          {r.models.map((m) => (
                            <span key={`${m.provider}/${m.model}`} className="whitespace-nowrap text-2xs">
                              <code className="font-mono text-ink-2">{m.model}</code>{' '}
                              <span className="tabular text-ink-3">{io(m)}</span>
                            </span>
                          ))}
                        </div>
                      ) : <span className="text-2xs text-ink-3">rules only</span>,
                  },
                  { key: 'case_id', label: 'Case', render: (r) => <span className="text-ink-3">{r.case_id}{!scope && r.job_id ? ` · ${r.job_id}` : ''}</span> },
                  { key: 'created_at', label: 'Processed', render: (r) => <span className="text-ink-3">{fmtTime(r.created_at)}</span> },
                ]}
              />
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
