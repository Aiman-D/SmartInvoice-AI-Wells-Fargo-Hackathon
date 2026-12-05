import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Button } from '../components/ui/Button';
import { Card, StatCard, PageHeader } from '../components/ui/Card';
import { ErrorBanner } from '../components/ui/States';
import { BackendRequired, useBackendReady, pct } from '../components/invoice/shared';

// Hand-written SVG chart of stp_rate and error_rate against the confidence threshold.
function CurveChart({ curve, threshold }) {
  const W = 640, H = 260, L = 44, R = 12, T = 12, B = 32;
  if (!curve?.length) return <div className="text-xs text-ink-3">No curve data.</div>;
  const x = (t) => L + ((t - 0.5) / 0.49) * (W - L - R);
  const y = (v) => T + (1 - Math.min(1, Math.max(0, v))) * (H - T - B);
  const line = (k) => curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.threshold).toFixed(1)},${y(p[k] || 0).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Straight-through rate and error rate by threshold">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-line" />
          <text x={L - 6} y={y(v) + 3} textAnchor="end" className="fill-ink-3" fontSize="10">{Math.round(v * 100)}%</text>
        </g>
      ))}
      {[0.5, 0.6, 0.7, 0.8, 0.9, 0.99].map((t) => (
        <text key={t} x={x(t)} y={H - 12} textAnchor="middle" className="fill-ink-3" fontSize="10">{t.toFixed(2)}</text>
      ))}
      <path d={line('stp_rate')} fill="none" strokeWidth="2" className="stroke-accent" />
      <path d={line('error_rate')} fill="none" strokeWidth="2" className="stroke-danger" />
      <line x1={x(threshold)} x2={x(threshold)} y1={T} y2={H - B} strokeDasharray="4 3" className="stroke-ink-3" />
      <g fontSize="11">
        <circle cx={L + 10} cy={T + 8} r="4" className="fill-accent" /><text x={L + 18} y={T + 12} className="fill-ink-2">Straight-through rate</text>
        <circle cx={L + 150} cy={T + 8} r="4" className="fill-danger" /><text x={L + 158} y={T + 12} className="fill-ink-2">Error rate</text>
      </g>
    </svg>
  );
}

export function AutomationDialPage() {
  const { ready } = useBackendReady();
  const { activeRole, addToast } = useApp();
  const [threshold, setThreshold] = useState(0.85);
  const [limit, setLimit] = useState(1000);
  const [live, setLive] = useState(null); // the policy the agent uses now
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    invoiceApi.policy().then((p) => { setLive(p); setThreshold(p.threshold); setLimit(p.auto_limit); }).catch(() => {});
  }, [ready]);

  const changed = live && (Math.abs(live.threshold - threshold) > 0.001 || live.auto_limit !== limit);
  const apply = async () => {
    setSaving(true);
    try {
      const p = await invoiceApi.setPolicy(threshold, limit);
      setLive(p);
      addToast(`Auto-pay policy saved: ${Math.round(p.threshold * 100)}% and $${p.auto_limit.toLocaleString()}. Applies to new invoices.`, 'success');
    } catch (e) {
      addToast(e.status === 403 ? 'Only an admin can change the auto-pay policy.' : e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!ready) return undefined;
    const t = setTimeout(async () => {
      try {
        setError('');
        setData(await invoiceApi.insights(threshold, limit));
      } catch (e) {
        setError(e.status === 404 ? 'Insights endpoint not available yet.' : e.message);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [ready, threshold, limit]);

  const wrong = data?.wrongly_auto_paid;
  const money = (v) => (typeof v === 'number' ? `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'n/a');

  return (
    <div className="space-y-6">
      <PageHeader meta="Operations" title="Automation dial" description="Try a confidence threshold and amount limit, see what would have been paid on its own, then apply it. Wrongly auto-paid should stay at zero." />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} />}
          <Card title="Policy" subtitle={live ? `Live now: ${Math.round(live.threshold * 100)}% confidence, up to $${live.auto_limit.toLocaleString()}. Changes apply to invoices processed after you save.` : undefined}>
            <div className="flex flex-wrap items-center gap-6">
              <label className="flex flex-1 min-w-[16rem] items-center gap-3 text-xs text-ink-3">
                Confidence threshold
                <input type="range" min="0.5" max="0.99" step="0.01" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="flex-1" aria-label="Confidence threshold" />
                <span className="tabular w-10 text-sm font-medium text-ink">{threshold.toFixed(2)}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-ink-3">
                Auto-pay limit ($)
                <input type="number" min="0" max="5000" step="100" value={limit} onChange={(e) => setLimit(Math.min(5000, Math.max(0, Number(e.target.value) || 0)))} className="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm text-ink" />
              </label>
              {activeRole === 'admin' ? (
                <Button size="sm" onClick={apply} loading={saving} disabled={!changed}>Apply policy</Button>
              ) : (
                <span className="text-xs text-ink-3">Only an admin can apply a new policy.</span>
              )}
            </div>
          </Card>
          {data ? (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard label="Hours saved / month" value={typeof data.hours_saved_month === 'number' ? data.hours_saved_month.toFixed(1) : 'n/a'} delta="at 1,500 invoices per month" />
                <StatCard label="Overbilling caught" value={money(data.overbilling_caught_usd)} />
                <StatCard label="Duplicates blocked" value={data.duplicates_blocked ?? 'n/a'} />
                <div className={`rounded-lg border px-5 py-4 shadow-card ${wrong === 0 ? 'border-ok/30 bg-ok-soft' : 'border-danger/30 bg-danger-soft'}`}>
                  <div className="text-xs font-medium text-ink-3">Wrongly auto-paid</div>
                  <div className={`mt-1.5 text-2xl font-semibold tabular ${wrong === 0 ? 'text-ok' : 'text-danger'}`}>{wrong ?? 'n/a'}</div>
                  <div className="mt-1 text-xs text-ink-3">{wrong === 0 ? 'No unsafe payments' : 'Raise the threshold'}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard label="Cases" value={data.cases ?? 0} />
                <StatCard label="Straight-through rate" value={pct(data.stp_rate)} />
                <StatCard label="Auto-paid" value={data.auto_paid ?? 0} />
                <StatCard label="Manual reviews" value={data.manual_reviews ?? 0} />
              </div>
              <Card title="Straight-through vs error rate" subtitle="Dashed line marks the selected threshold.">
                <CurveChart curve={data.curve} threshold={threshold} />
              </Card>
            </>
          ) : !error && <div className="text-sm text-ink-3">Loading insights...</div>}
        </>
      )}
    </div>
  );
}
