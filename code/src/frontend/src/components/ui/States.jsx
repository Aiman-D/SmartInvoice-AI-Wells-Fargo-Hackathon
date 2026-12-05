import React from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Button } from './Button';
import { fadeUp } from './motion';

// ---------------------------------------------------------------------------
// Skeletons — shimmer placeholders while data loads (animation off for reduced motion).
// ---------------------------------------------------------------------------

export function Skeleton({ className = 'h-3 w-full' }) {
  return (
    <div className={`relative overflow-hidden rounded bg-subtle ${className}`} aria-hidden="true">
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
    </div>
  );
}

export function SkeletonText({ lines = 3, className = '' }) {
  return (
    <div className={`space-y-2 ${className}`} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`h-3 ${i === lines - 1 ? 'w-2/3' : 'w-full'}`} />
      ))}
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="rounded-lg border border-line bg-surface px-5 py-4 shadow-card" aria-hidden="true">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-2.5 h-3 w-32" />
    </div>
  );
}

export function CardSkeleton({ lines = 4 }) {
  return (
    <div className="rounded-lg border border-line bg-surface shadow-card" aria-hidden="true">
      <div className="border-b border-line px-5 py-4">
        <Skeleton className="h-3.5 w-40" />
      </div>
      <div className="p-5">
        <SkeletonText lines={lines} />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-card" role="status" aria-label="Loading">
      <div className="flex items-center gap-4 border-b border-line bg-subtle px-5 py-2.5">
        <Skeleton className="h-2.5 w-16 bg-line" />
        <Skeleton className="h-2.5 w-24 bg-line" />
        <Skeleton className="ml-auto h-2.5 w-12 bg-line" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-5 py-3.5 last:border-0">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 flex-1" />
          <Skeleton className="h-3 w-12" />
        </div>
      ))}
    </div>
  );
}

// Inline spinner with a label, for sections that are loading
export function LoadingState({ label = 'Loading…', className = '' }) {
  return (
    <div role="status" className={`flex items-center gap-2 py-6 text-sm text-ink-3 ${className}`}>
      <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Error and empty states
// ---------------------------------------------------------------------------

export function ErrorBanner({ message = 'Something went wrong.', onRetry }) {
  return (
    <motion.div
      initial={fadeUp.initial}
      animate={fadeUp.animate}
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{message}</span>
      </div>
      {onRetry && (
        <Button variant="secondary" size="xs" onClick={onRetry}>
          <RefreshCw /> Retry
        </Button>
      )}
    </motion.div>
  );
}

export function EmptyState({ title = 'No records yet', description, action, icon: Icon = Inbox, compact = false }) {
  return (
    <motion.div
      initial={fadeUp.initial}
      animate={fadeUp.animate}
      className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface text-center ${
        compact ? 'px-5 py-8' : 'px-6 py-14'
      }`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-subtle text-ink-3 shadow-xs">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h4 className="mt-4 text-sm font-semibold text-ink">{title}</h4>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}
