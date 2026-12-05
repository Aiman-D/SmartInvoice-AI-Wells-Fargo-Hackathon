import React, { useId } from 'react';
import { motion } from 'framer-motion';

// Segmented filter / view switcher with a sliding selection pill.
//
//   <SegmentedControl value={filter} onChange={setFilter}
//     options={[{ value: 'mine', label: 'Mine', count: 4 }, { value: 'all', label: 'All' }]} />
export function SegmentedControl({ options = [], value, onChange, size = 'sm', ariaLabel, className = '' }) {
  const groupId = useId();
  const pad = size === 'xs' ? 'px-2 py-0.5 text-2xs' : 'px-2.5 py-1 text-xs';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-md border border-line bg-subtle p-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange?.(opt.value)}
            className={`relative rounded-[6px] font-medium transition-colors duration-150 focus-ring ${pad} ${
              active ? 'text-ink' : 'text-ink-3 hover:text-ink'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${groupId}`}
                className="absolute inset-0 rounded-[6px] bg-surface shadow-xs ring-1 ring-line"
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.label}
              {typeof opt.count === 'number' && (
                <span
                  className={`tabular rounded px-1 text-2xs ${active ? 'bg-accent-soft text-accent-ink' : 'bg-line/70 text-ink-3'}`}
                >
                  {opt.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
