import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, CircleSlash, Scale, Eye } from 'lucide-react';
import { CLASSES } from './shared';
import { EASE_OUT } from '../ui/motion';

// Classification colours come from the cls-* design tokens.
export const CLASS_STYLE = {
  Authorised: { bar: 'bg-cls-authorised-dot', soft: 'bg-cls-authorised-soft', text: 'text-cls-authorised', icon: CheckCircle2, hint: 'Cleared for payment' },
  'Work not done': { bar: 'bg-cls-wnd-dot', soft: 'bg-cls-wnd-soft', text: 'text-cls-wnd', icon: CircleSlash, hint: 'Nothing to pay' },
  Dispute: { bar: 'bg-cls-dispute-dot', soft: 'bg-cls-dispute-soft', text: 'text-cls-dispute', icon: Scale, hint: 'Billing conflicts with evidence' },
  'Need Review': { bar: 'bg-cls-review-dot', soft: 'bg-cls-review-soft', text: 'text-cls-review', icon: Eye, hint: 'A person must decide' },
};

const pctOf = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : 0);

// Stacked overview bar + one row per outcome with count, share and an animated bar.
// `onSelect(cls)` makes rows act as filters; `selected` highlights the active one.
export function ClassificationBreakdown({ byClass = {}, total = 0, onSelect, selected }) {
  const rows = CLASSES.map((c) => ({ cls: c, count: byClass[c] || 0 }));

  return (
    <div>
      {/* Overview: one stacked bar */}
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-subtle"
        role="img"
        aria-label={rows.map((r) => `${r.cls}: ${r.count}`).join(', ')}
      >
        {total > 0 &&
          rows.map((r, i) =>
            r.count ? (
              <motion.div
                key={r.cls}
                className={`h-full ${CLASS_STYLE[r.cls].bar} ${i ? 'border-l-2 border-surface' : ''}`}
                initial={{ width: 0 }}
                whileInView={{ width: `${pctOf(r.count, total)}%` }}
                viewport={{ once: true }}
                transition={{ duration: 0.8, delay: 0.1 + i * 0.08, ease: EASE_OUT }}
              />
            ) : null
          )}
      </div>

      <ul className="mt-5 space-y-1">
        {rows.map((r, i) => {
          const s = CLASS_STYLE[r.cls];
          const Icon = s.icon;
          const share = pctOf(r.count, total);
          const active = selected === r.cls;
          const Tag = onSelect ? 'button' : 'div';
          return (
            <li key={r.cls}>
              <Tag
                {...(onSelect
                  ? {
                      type: 'button',
                      onClick: () => onSelect(active ? '' : r.cls),
                      'aria-pressed': active,
                      title: active ? 'Clear filter' : `Show ${r.cls} invoices`,
                    }
                  : {})}
                className={`group w-full rounded-md px-2.5 py-2 text-left transition-colors ${
                  onSelect ? 'focus-ring hover:bg-subtle' : ''
                } ${active ? 'bg-subtle ring-1 ring-inset ring-line-strong' : ''}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${s.soft} ${s.text}`}>
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-ink">{r.cls}</span>
                      <span className="shrink-0 text-xs tabular text-ink-3">
                        <span className="font-semibold text-ink">{r.count}</span>
                        <span className="mx-1 text-line-strong">·</span>
                        {share}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle group-hover:bg-line/70">
                      <motion.div
                        className={`h-full rounded-full ${s.bar}`}
                        initial={{ width: 0 }}
                        whileInView={{ width: `${share}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.8, delay: 0.15 + i * 0.08, ease: EASE_OUT }}
                      />
                    </div>
                  </div>
                </div>
              </Tag>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 px-2.5 text-2xs text-ink-3">
        {total ? `${total} processed invoice${total === 1 ? '' : 's'} in this workspace.` : 'No invoices processed yet.'}
        {onSelect && total > 0 ? ' Select an outcome to filter the activity table.' : ''}
      </p>
    </div>
  );
}
