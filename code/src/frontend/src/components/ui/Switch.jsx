import React, { useId } from 'react';
import { motion } from 'framer-motion';

// Accessible on/off switch with a label and optional description.
export function Switch({ checked, onChange, label, description, disabled = false, className = '' }) {
  const id = useId();
  return (
    <div className={`flex items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        <label htmlFor={id} className={`block text-sm font-medium ${disabled ? 'text-ink-3' : 'text-ink'}`}>
          {label}
        </label>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? 'bg-accent' : 'bg-line-strong'
        }`}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 600, damping: 35 }}
          className={`h-5 w-5 rounded-full bg-white shadow-xs ${checked ? 'ml-[22px]' : 'ml-0.5'}`}
        />
      </button>
    </div>
  );
}
