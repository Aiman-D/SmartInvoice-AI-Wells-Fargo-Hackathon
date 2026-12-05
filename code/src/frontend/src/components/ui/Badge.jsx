import React from 'react';

// Status chip: tinted background, coloured text, optional dot. Use only for status, priority
// or a small categorical label — never as decoration.
const TONES = {
  danger: { chip: 'bg-danger-soft text-danger ring-danger/15', dot: 'bg-danger' },
  warn: { chip: 'bg-warn-soft text-warn ring-warn/15', dot: 'bg-warn' },
  ok: { chip: 'bg-ok-soft text-ok ring-ok/15', dot: 'bg-ok' },
  info: { chip: 'bg-info-soft text-info ring-info/15', dot: 'bg-info' },
  accent: { chip: 'bg-accent-soft text-accent-ink ring-accent/15', dot: 'bg-accent' },
  secondary: { chip: 'bg-secondary-soft text-secondary-ink ring-secondary/15', dot: 'bg-secondary' },
  neutral: { chip: 'bg-subtle text-ink-2 ring-line-strong/60', dot: 'bg-ink-3' },
  // Invoice classification outcomes
  authorised: { chip: 'bg-cls-authorised-soft text-cls-authorised ring-cls-authorised/15', dot: 'bg-cls-authorised-dot' },
  wnd: { chip: 'bg-cls-wnd-soft text-cls-wnd ring-cls-wnd/15', dot: 'bg-cls-wnd-dot' },
  dispute: { chip: 'bg-cls-dispute-soft text-cls-dispute ring-cls-dispute/15', dot: 'bg-cls-dispute-dot' },
  review: { chip: 'bg-cls-review-soft text-cls-review ring-cls-review/15', dot: 'bg-cls-review-dot' },
};

// Existing variant names used across pages → tone
const VARIANT_TONE = {
  critical: 'danger',
  flagged: 'danger',
  error: 'danger',
  high: 'warn',
  warning: 'warn',
  medium: 'info',
  in_progress: 'info',
  info: 'info',
  open: 'neutral',
  low: 'neutral',
  neutral: 'neutral',
  resolved: 'ok',
  success: 'ok',
  accent: 'accent',
  // Classification names map straight to their outcome colours
  Authorised: 'authorised',
  'Work not done': 'wnd',
  Dispute: 'dispute',
  'Need Review': 'review',
};

const SIZES = {
  sm: 'px-1.5 py-0.5 text-2xs',
  md: 'px-2 py-0.5 text-xs',
};

export function Badge({ children, variant = 'neutral', dot = false, size = 'sm', className = '' }) {
  const tone = TONES[VARIANT_TONE[variant] || variant] || TONES.neutral;
  const text = typeof children === 'string' ? children.replace(/_/g, ' ') : children;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded font-medium capitalize ring-1 ring-inset ${
        SIZES[size] || SIZES.sm
      } ${tone.chip} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />}
      {text}
    </span>
  );
}
