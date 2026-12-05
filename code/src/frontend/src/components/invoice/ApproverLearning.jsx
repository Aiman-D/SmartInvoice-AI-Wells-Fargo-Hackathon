import React from 'react';
import { motion } from 'framer-motion';
import { EASE_OUT } from '../ui/motion';
import { ClassBadge, pct, relativeTime } from './shared';

function Eyebrow({ children }) {
  return <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

/**
 * Agent versus approver: how often people agreed with the agent, which checks they overrule, and the overrides
 * themselves. Every figure comes from the dashboard's `learning` block.
 */
export function ApproverLearning({ learning, onOpenCase }) {
  if (!learning) return null;

  const decided = learning.decided ?? 0;
  if (decided === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong px-5 py-8 text-center">
        <p className="font-editorial text-lg text-ink">Agent versus approver</p>
        <p className="mt-1 text-xs text-ink-3">No human decisions yet. Approve, reject or override a case to start measuring agreement.</p>
      </div>
    );
  }

  const agreed = learning.agreed ?? 0;
  const recommendations = learning.recommendations || {};
  const drafts = learning.drafts || {};
  const overrides = (learning.overrides || []).map((o, idx) => ({ ...o, key: `${o.case_id || 'case'}-${o.ts || idx}-${idx}` }));
  const mostOverruled = learning.most_overruled_checks || [];
  const maxCount = Math.max(1, ...mostOverruled.map((k) => k.count || 0));

  return (
    <div>
      {/* agreement */}
      <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <Eyebrow>Agreement with the agent</Eyebrow>
          <div className="mt-2 font-editorial text-[44px] leading-none tabular text-ink">{pct(learning.agreement_rate)}</div>
          <p className="mt-2 text-xs text-ink-2">
            People agreed with the agent's classification on <span className="font-semibold text-ink">{agreed}</span> of {decided} decided case
            {decided === 1 ? '' : 's'}.
          </p>
          <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-danger/25" role="img" aria-label={`${agreed} agreed, ${decided - agreed} changed`}>
            <motion.span
              className="h-full bg-ok"
              initial={{ width: 0 }}
              animate={{ width: `${(agreed / decided) * 100}%` }}
              transition={{ duration: 0.6, ease: EASE_OUT }}
            />
          </div>
          <div className="mt-1 flex justify-between text-2xs text-ink-3">
            <span>agreed {agreed}</span>
            <span>changed {decided - agreed}</span>
          </div>
        </div>
        <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-4 border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <div>
            <dt className="text-2xs text-ink-3">Review-agent recommendations followed</dt>
            <dd className="mt-1 font-mono text-lg font-medium tabular text-ink">
              {recommendations.followed ?? 0}
              <span className="text-ink-3">/{recommendations.total ?? 0}</span>
            </dd>
          </div>
          <div>
            <dt className="text-2xs text-ink-3">Vendor drafts sent</dt>
            <dd className="mt-1 font-mono text-lg font-medium tabular text-ink">{drafts.sent ?? 0}</dd>
            <dd className="text-2xs text-ink-3">{drafts.edited ?? 0} edited by an approver</dd>
          </div>
        </dl>
      </div>

      {/* most overruled checks */}
      <div className="mt-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Eyebrow>Checks people overrule most</Eyebrow>
          <span className="text-2xs text-ink-3">Candidates for rule tuning; rules change only through a reviewed release.</span>
        </div>
        {mostOverruled.length ? (
          <ul className="mt-2.5 space-y-2">
            {mostOverruled.map((k, i) => (
              <li
                key={k.id || k.name}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)_1.5rem] items-center gap-3 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_1.5rem]"
              >
                <span className="min-w-0 truncate text-ink" title={k.id}>
                  {k.name || k.id}
                  {k.id && k.name && k.name !== k.id && <span className="ml-2 font-mono text-2xs text-ink-3">{k.id}</span>}
                </span>
                <span className="h-1.5 rounded-full bg-subtle">
                  <motion.span
                    className="block h-full rounded-full bg-navy-600"
                    initial={{ width: 0 }}
                    animate={{ width: `${((k.count || 0) / maxCount) * 100}%` }}
                    transition={{ duration: 0.5, delay: i * 0.05, ease: EASE_OUT }}
                  />
                </span>
                <span className="text-right font-mono font-medium tabular text-ink">{k.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-ink-3">No failed checks have been overruled to Authorised yet.</p>
        )}
      </div>

      {/* overrides */}
      <div className="mt-7">
        <Eyebrow>Recent overrides</Eyebrow>
        {overrides.length ? (
          <ol className="mt-2 divide-y divide-dotted divide-line-strong border-t border-ink/70">
            {overrides.map((o) => (
              <li key={o.key} className="py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <button
                    type="button"
                    onClick={() => onOpenCase?.(o.case_id)}
                    className="rounded font-mono font-medium text-accent hover:underline focus-ring"
                  >
                    {o.case_id}
                  </button>
                  <ClassBadge value={o.from} />
                  <span className="text-ink-3" aria-label="to">
                    →
                  </span>
                  <ClassBadge value={o.to} />
                  <span className="ml-auto text-2xs text-ink-3" title={o.ts ? new Date(o.ts).toLocaleString() : ''}>
                    {o.actor} · {relativeTime(o.ts)}
                  </span>
                </div>
                {o.note && <p className="mt-1 text-ink-2">“{o.note}”</p>}
                {o.failed_checks?.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <span className="text-2xs text-ink-3">Overruled:</span>
                    {o.failed_checks.slice(0, 4).map((id) => (
                      <code key={id} className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-2">
                        {id}
                      </code>
                    ))}
                    {o.failed_checks.length > 4 && <span className="text-2xs text-ink-3">+{o.failed_checks.length - 4} more</span>}
                  </div>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-xs text-ink-3">No overrides recorded yet.</p>
        )}
      </div>
    </div>
  );
}
