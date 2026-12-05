import React from 'react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { ClassBadge } from './shared';

const money = (v) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return 'n/a';
  const n = Number(v);
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
};

const fmtDelta = (v) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return null;
  const n = Number(v);
  if (n === 0) return '$0.00';
  return `${n < 0 ? '-' : '+'}$${Math.abs(n).toFixed(2)}`;
};

const failId = (x) => (typeof x === 'string' ? x : x?.name || x?.id || '');

// Deterministic counterfactuals: shows single invoice edits and the combined outcome.
export function WhatWouldPass({ counterfactuals }) {
  if (!counterfactuals) return null;
  const { current, fixes = [], combined, not_fixable: notFixable = [] } = counterfactuals;

  return (
    <Card
      title="What would make this pass?"
      subtitle="Deterministic: each fix re-runs the rules on a corrected copy"
    >
      <div className="space-y-3 text-xs">
        {current && (
          <div className="flex flex-wrap items-center gap-2 text-ink-2">
            <span className="text-ink-3">Current</span>
            <ClassBadge value={current.classification} />
            <Badge variant="accent">{current.route || 'n/a'}</Badge>
            {current.total !== null && current.total !== undefined && (
              <span className="tabular text-ink-3">Total {money(current.total)}</span>
            )}
          </div>
        )}

        {fixes.length > 0 && (
          <ul className="divide-y divide-line rounded-md border border-line">
            {fixes.map((f, i) => {
              const delta = fmtDelta(f.amount_delta);
              const hasRange = f.from !== undefined && f.from !== null && f.to !== undefined && f.to !== null;
              return (
                <li key={f.id || i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-medium text-ink">{f.label}</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasRange && (
                        <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-2">
                          {String(f.from)} → {String(f.to)}
                        </span>
                      )}
                      {delta && (
                        <span
                          className={`tabular rounded px-1.5 py-0.5 text-2xs font-medium ${
                            Number(f.amount_delta) < 0 ? 'bg-ok-soft text-ok' : 'bg-subtle text-ink-2'
                          }`}
                        >
                          {delta}
                        </span>
                      )}
                      {(f.clauses || []).map((cl) => (
                        <code key={cl} className="rounded bg-accent-soft px-1 py-0.5 font-mono text-2xs text-accent-ink">
                          {cl}
                        </code>
                      ))}
                    </div>
                    {f.still_failing?.length > 0 && (
                      <div className="text-2xs text-ink-3">
                        still needs: {f.still_failing.map(failId).filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <ClassBadge value={f.classification} />
                    <Badge variant="accent">{f.route || 'n/a'}</Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {combined && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/30 bg-accent-soft px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{combined.label || 'Corrected invoice'}</span>
                {combined.total_from !== null && combined.total_from !== undefined && combined.total_to !== null && combined.total_to !== undefined && (
                  <span className="tabular font-mono text-2xs text-accent-ink">
                    {money(combined.total_from)} → {money(combined.total_to)}
                  </span>
                )}
              </div>
              {combined.still_failing?.length > 0 && (
                <div className="text-2xs text-ink-2">
                  still needs: {combined.still_failing.map(failId).filter(Boolean).join(', ')}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <ClassBadge value={combined.classification} />
              <Badge variant="accent">{combined.route || 'n/a'}</Badge>
            </div>
          </div>
        )}

        {notFixable.length > 0 && (
          <div>
            <div className="eyebrow mb-1.5">Needs a person</div>
            <ul className="divide-y divide-line rounded-md border border-line bg-subtle">
              {notFixable.map((item, i) => (
                <li key={item.id || i} className="px-3 py-2">
                  <div className="font-medium text-ink">{item.name}</div>
                  {item.reason && <div className="text-ink-2">{item.reason}</div>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}
