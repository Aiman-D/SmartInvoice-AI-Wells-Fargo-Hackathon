import React from 'react';
import { motion } from 'framer-motion';
import { fadeUp, EASE_OUT } from './motion';

// White panel with an optional header row (title, subtitle, action).
// `bodyClassName="p-0"` lets tables and lists run edge to edge.
// `interactive` adds hover elevation for clickable cards; `animate={false}` skips the entrance fade.
export function Card({
  title,
  subtitle,
  action,
  icon: Icon,
  children,
  className = '',
  bodyClassName = 'p-5',
  interactive = false,
  animate = true,
  ...rest
}) {
  return (
    <motion.section
      initial={animate ? fadeUp.initial : false}
      animate={fadeUp.animate}
      whileHover={interactive ? { y: -2 } : undefined}
      className={`rounded-lg border border-line bg-surface shadow-card ${
        interactive ? 'transition-shadow duration-200 hover:shadow-raised' : ''
      } ${className}`}
      {...rest}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-subtle text-ink-2">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              {title && <h3 className="truncate text-sm font-semibold tracking-tight text-ink">{title}</h3>}
              {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </motion.section>
  );
}

const STAT_TONES = {
  default: { value: 'text-ink', icon: 'bg-subtle text-ink-2' },
  accent: { value: 'text-ink', icon: 'bg-accent-soft text-accent' },
  ok: { value: 'text-ok', icon: 'bg-ok-soft text-ok' },
  warn: { value: 'text-warn', icon: 'bg-warn-soft text-warn' },
  danger: { value: 'text-danger', icon: 'bg-danger-soft text-danger' },
  info: { value: 'text-ink', icon: 'bg-info-soft text-info' },
};

// Metric tile: label, value, one line of context.
// Optional: `icon` (lucide component), `tone`, `onClick` (renders as a button with hover lift),
// `footer` (node under the delta), `loading` (skeleton value). `accent` is accepted for compatibility.
// eslint-disable-next-line no-unused-vars
export function StatCard({ label, value, delta, icon: Icon, accent, tone = 'default', onClick, footer, loading = false, className = '' }) {
  const t = STAT_TONES[tone] || STAT_TONES.default;
  const clickable = typeof onClick === 'function';
  const Tag = clickable ? motion.button : motion.div;

  return (
    <Tag
      type={clickable ? 'button' : undefined}
      onClick={onClick}
      initial={fadeUp.initial}
      animate={fadeUp.animate}
      whileHover={clickable ? { y: -2 } : undefined}
      className={`group relative flex w-full flex-col justify-start rounded-lg border border-line bg-surface px-5 py-4 text-left shadow-card ${
        clickable ? 'cursor-pointer transition-[box-shadow,border-color] duration-200 hover:border-line-strong hover:shadow-raised focus-ring' : ''
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="text-xs font-medium text-ink-3">{label}</div>
        {Icon && (
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${t.icon}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      {loading ? (
        <div className="relative mt-2 h-7 w-24 overflow-hidden rounded-md bg-subtle">
          <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
        </div>
      ) : (
        <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular ${t.value}`}>{value}</div>
      )}
      {delta && <div className="mt-1 text-xs text-ink-3">{delta}</div>}
      {footer && <div className="mt-2">{footer}</div>}
    </Tag>
  );
}

// Page title row used at the top of every page.
// `meta` renders as a small eyebrow above the title; `icon` adds a tinted tile beside it.
export function PageHeader({ title, description, actions, meta, icon: Icon, children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_OUT } }}
      className="mb-6 flex flex-wrap items-end justify-between gap-4"
    >
      <div className="flex min-w-0 items-start gap-3.5">
        {Icon && (
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent shadow-xs">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          {meta && <div className="eyebrow mb-1.5">{meta}</div>}
          <h1 className="text-title text-ink sm:text-display">{title}</h1>
          {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-2">{description}</p>}
          {children}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  );
}
