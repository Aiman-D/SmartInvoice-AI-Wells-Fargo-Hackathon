import React from 'react';

export function Card({ title, subtitle, action, children, className = '', bodyClassName = 'p-5' }) {
  return (
    <section className={`rounded-lg border border-line bg-surface shadow-card ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {title && <h3 className="truncate text-sm font-semibold text-ink">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

// Plain metric tile: label, big number, one line of context. The `icon` and `accent`
// props are accepted for compatibility but intentionally not rendered (decorative noise).
// eslint-disable-next-line no-unused-vars
export function StatCard({ label, value, delta, icon, accent, tone }) {
  const valueTone = tone === 'danger' ? 'text-danger' : 'text-ink';
  return (
    <div className="rounded-lg border border-line bg-surface px-5 py-4 shadow-card">
      <div className="text-xs font-medium text-ink-3">{label}</div>
      <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular ${valueTone}`}>{value}</div>
      {delta && <div className="mt-1 text-xs text-ink-3">{delta}</div>}
    </div>
  );
}

// Page title row used at the top of every page.
export function PageHeader({ title, description, actions, meta }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {meta && <div className="eyebrow mb-1">{meta}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
