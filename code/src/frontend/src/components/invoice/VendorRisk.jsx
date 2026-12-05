import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/States';
import { openCase } from './shared';

const DEFAULT_NOTE = 'Advisory. Signals never change a decision; the rules do.';

const LEVEL_VARIANT = {
  low: 'neutral',
  medium: 'warn',
  high: 'danger',
};

function scoreBarTone(level, score) {
  if (level === 'high' || score >= 50) return 'bg-danger';
  if (level === 'medium' || score >= 20) return 'bg-warn';
  return 'bg-ok';
}

/**
 * Header chip summarising a case's vendor risk score with top signal labels in a tooltip.
 */
export function VendorRiskChip({ risk }) {
  if (!risk) return null;
  const level = risk.level || 'low';
  const score = risk.score ?? 0;
  const topLabels = Array.isArray(risk.top) ? risk.top.filter(Boolean) : [];
  const tooltip = topLabels.length > 0 ? topLabels.join(', ') : 'No vendor risk signals triggered';

  return (
    <span title={tooltip} className="inline-flex">
      <Badge variant={LEVEL_VARIANT[level] || 'neutral'} dot className="normal-case">
        {`Vendor risk: ${level} (${score})`}
      </Badge>
    </span>
  );
}

/**
 * Dashboard card displaying deterministic, advisory vendor risk scores and expandable signals.
 */
export function VendorRiskCard({ refreshKey = 0 }) {
  const { setActiveTab } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await invoiceApi.vendorRisk();
      setData(res);
    } catch (e) {
      setError(e.message || 'Failed to load vendor risk.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const toggleVendor = (vendorId) => {
    setExpanded((prev) => ({ ...prev, [vendorId]: !prev[vendorId] }));
  };

  const vendors = data?.vendors || [];
  const subtitle = data?.note || DEFAULT_NOTE;

  return (
    <Card title="Vendor risk" subtitle={subtitle}>
      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading && !data ? (
        <p className="text-xs text-ink-3">Loading vendor risk...</p>
      ) : vendors.length === 0 ? (
        <p className="text-xs text-ink-3">No vendor activity yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-ink-3">
                <th className="px-3 py-2 font-medium">Vendor</th>
                <th className="px-3 py-2 font-medium">Cases</th>
                <th className="px-3 py-2 font-medium">Risk score</th>
                <th className="px-3 py-2 font-medium text-right">Signals</th>
              </tr>
            </thead>
            <tbody>
              {vendors.map((v) => {
                const score = Math.max(0, Math.min(100, Number(v.score) || 0));
                const level = v.level || 'low';
                const signals = v.signals || [];
                const isOpen = Boolean(expanded[v.vendor_id]);

                return (
                  <React.Fragment key={v.vendor_id}>
                    <tr className="border-b border-line last:border-0 hover:bg-subtle">
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">{v.name || v.vendor_id}</span>
                          <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-3">
                            {v.vendor_id}
                          </code>
                        </div>
                      </td>
                      <td className="px-3 py-2 tabular text-ink">{v.cases ?? 0}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded bg-subtle">
                            <div
                              className={`h-full ${scoreBarTone(level, score)}`}
                              style={{ width: `${score}%` }}
                            />
                          </div>
                          <span className="w-6 text-right tabular text-2xs font-medium text-ink">
                            {score}
                          </span>
                          <Badge variant={LEVEL_VARIANT[level] || 'neutral'} dot>
                            {level}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {signals.length > 0 ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            aria-expanded={isOpen}
                            onClick={() => toggleVendor(v.vendor_id)}
                          >
                            {isOpen ? <ChevronDown /> : <ChevronRight />}
                            {signals.length} {signals.length === 1 ? 'signal' : 'signals'}
                          </Button>
                        ) : (
                          <span className="text-2xs text-ink-3">0 signals</span>
                        )}
                      </td>
                    </tr>
                    {isOpen && signals.length > 0 && (
                      <tr className="border-b border-line last:border-0 bg-subtle/50">
                        <td colSpan={4} className="px-3 py-3">
                          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
                            {signals.map((s, idx) => (
                              <li key={s.id || idx} className="space-y-1 px-3 py-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium text-ink">{s.label || s.id}</span>
                                  <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs font-medium text-ink-2 tabular">
                                    +{s.weight}
                                  </span>
                                </div>
                                {s.detail && <div className="text-ink-2">{s.detail}</div>}
                                {(s.case_ids || []).length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                    {s.case_ids.map((cid) => (
                                      <button
                                        key={cid}
                                        type="button"
                                        onClick={() => openCase(setActiveTab, cid)}
                                        className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs font-medium text-accent hover:bg-accent-soft hover:underline"
                                      >
                                        {cid}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
