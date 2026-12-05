import React from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { EASE_OUT } from './motion';

// Horizontal step indicator. `steps`: [{ id, label, hint? }], `current`: index of the active step.
// Steps before `current` are complete. Purely presentational (not clickable).
export function Stepper({ steps = [], current = 0, className = '' }) {
  const now = steps[current];
  return (
    <div className={className}>
      <ol className="flex items-center gap-2 sm:gap-3" aria-label="Progress">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.id} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3" aria-current={active ? 'step' : undefined}>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="relative flex h-7 w-7 shrink-0 items-center justify-center">
                  {active && (
                    <motion.span
                      layoutId="stepper-ring"
                      className="absolute inset-0 rounded-full ring-4 ring-accent/15"
                      transition={{
                        type: 'spring',
                        stiffness: 400,
                        damping: 34,
                      }}
                    />
                  )}
                  <motion.span
                    initial={false}
                    animate={{ scale: active ? 1 : 0.92 }}
                    transition={{ duration: 0.25, ease: EASE_OUT }}
                    className={`relative flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-300 ${
                      done ? 'bg-accent text-white' : active ? 'bg-accent text-white shadow-glow-accent' : 'border border-line-strong bg-surface text-ink-3'
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                  </motion.span>
                </span>
                <span className="hidden min-w-0 md:block">
                  <span className={`block truncate text-xs font-semibold ${active || done ? 'text-ink' : 'text-ink-3'}`}>{s.label}</span>
                  {s.hint && <span className="block truncate text-2xs text-ink-3">{s.hint}</span>}
                </span>
                <span className="sr-only md:hidden">{s.label}</span>
              </div>
              {i < steps.length - 1 && (
                <span className="relative h-px min-w-[1rem] flex-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <motion.span
                    className="absolute inset-y-0 left-0 bg-accent"
                    initial={false}
                    animate={{ width: done ? '100%' : '0%' }}
                    transition={{ duration: 0.45, ease: EASE_OUT }}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {now && (
        <p className="mt-2 text-xs text-ink-3 md:hidden" aria-hidden="true">
          Step {current + 1} of {steps.length} · <span className="font-semibold text-ink">{now.label}</span>
        </p>
      )}
    </div>
  );
}
