import React from 'react';

// Restrained status chip: tinted background, coloured text, optional dot. No borders, no glow.
const TONES = {
  danger: { chip: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  warn: { chip: 'bg-warn-soft text-warn', dot: 'bg-warn' },
  ok: { chip: 'bg-ok-soft text-ok', dot: 'bg-ok' },
  info: { chip: 'bg-info-soft text-info', dot: 'bg-info' },
  accent: { chip: 'bg-accent-soft text-accent-ink', dot: 'bg-accent' },
  neutral: { chip: 'bg-subtle text-ink-2', dot: 'bg-ink-3' },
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
};

export function Badge({ children, variant = 'neutral', dot = false, className = '' }) {
  const tone = TONES[VARIANT_TONE[variant] || variant] || TONES.neutral;
  const text = typeof children === 'string' ? children.replace(/_/g, ' ') : children;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-medium capitalize ${tone.chip} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />}
      {text}
    </span>
  );
}
