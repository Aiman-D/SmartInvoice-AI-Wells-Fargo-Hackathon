import React from 'react';
import { Card, StatCard } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { ClassBadge, SimpleTable, fmtTime, pct } from './shared';

/**
 * Dashboard card comparing agent classifications and recommendations against human approver decisions.
 */
export function ApproverLearning({ learning, onOpenCase }) {
  if (!learning) return null;

  const decided = learning.decided ?? 0;
  if (decided === 0) {
    return (
      <Card title="Agent vs approver">
        <p className="text-xs text-ink-3">
          No human decisions yet. Approve, reject or override a case to start measuring agreement.
        </p>
      </Card>
    );
  }

  const agreed = learning.agreed ?? 0;
  const recommendations = learning.recommendations || {};
  const drafts = learning.drafts || {};
  const overrides = (learning.overrides || []).map((o, idx) => ({
    ...o,
    id: `${o.case_id || 'case'}-${o.ts || idx}-${idx}`,
  }));
  const mostOverruled = learning.most_overruled_checks || [];

  return (
    <Card title="Agent vs approver">
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Agreement rate"
            value={pct(learning.agreement_rate)}
            delta={`${agreed} agreed of ${decided} decided`}
          />
          <StatCard
            label="Recommendations followed"
            value={`${recommendations.followed ?? 0}/${recommendations.total ?? 0}`}
            delta="Review-agent recommendations"
          />
          <StatCard
            label="Drafts sent"
            value={drafts.sent ?? 0}
            delta={`${drafts.edited ?? 0} edited by approver`}
          />
        </div>

        <div>
          <h4 className="mb-2 text-xs font-medium text-ink">Recent overrides</h4>
          <div className="rounded-md border border-line">
            <SimpleTable
              rows={overrides}
              empty="No overrides recorded yet."
              onRowClick={onOpenCase ? (r) => r.case_id && onOpenCase(r.case_id) : undefined}
              columns={[
                {
                  key: 'case_id',
                  label: 'Case',
                  render: (r) => (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCase?.(r.case_id);
                      }}
                      className="font-mono font-medium text-accent hover:underline"
                    >
                      {r.case_id}
                    </button>
                  ),
                },
                { key: 'ts', label: 'When', render: (r) => fmtTime(r.ts) },
                { key: 'actor', label: 'Who' },
                {
                  key: 'change',
                  label: 'From → To',
                  render: (r) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ClassBadge value={r.from} />
                      <span className="text-ink-3">→</span>
                      <ClassBadge value={r.to} />
                    </div>
                  ),
                },
                {
                  key: 'note',
                  label: 'Note',
                  render: (r) => <span className="text-ink-2">{r.note || '—'}</span>,
                },
                {
                  key: 'failed_checks',
                  label: 'Overruled checks',
                  render: (r) =>
                    r.failed_checks?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {r.failed_checks.map((chkId) => (
                          <code key={chkId} className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-2">
                            {chkId}
                          </code>
                        ))}
                      </div>
                    ) : (
                      <span className="text-ink-3">None</span>
                    ),
                },
              ]}
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-medium text-ink">Checks people overrule most</h4>
            <span className="text-2xs text-ink-3">
              Candidates for rule tuning; rules change only through a reviewed release.
            </span>
          </div>
          {mostOverruled.length > 0 ? (
            <ul className="divide-y divide-line rounded-md border border-line">
              {mostOverruled.map((chk) => (
                <li key={chk.id || chk.name} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="text-ink">{chk.name || chk.id}</span>
                    {chk.id && chk.name && chk.name !== chk.id && (
                      <code className="ml-2 rounded bg-subtle px-1 py-0.5 font-mono text-2xs text-ink-3">
                        {chk.id}
                      </code>
                    )}
                  </div>
                  <Badge variant="neutral" className="tabular">{chk.count}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-3">No failed checks have been overruled to Authorised yet.</p>
          )}
        </div>
      </div>
    </Card>
  );
}
