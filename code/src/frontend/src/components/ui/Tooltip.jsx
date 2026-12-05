import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { popover } from './motion';

const PLACEMENT = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  left: 'right-full top-1/2 mr-2 -translate-y-1/2',
  right: 'left-full top-1/2 ml-2 -translate-y-1/2',
  'bottom-end': 'top-full right-0 mt-2',
};

// Lightweight tooltip shown on hover and keyboard focus. Wraps its trigger in an inline span.
// Keep content short; for rich content use a popover instead.
export function Tooltip({ content, children, placement = 'top', delay = 250, className = '' }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const id = useId();
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!content) return children;

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  return (
    <span
      className={`relative inline-flex ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
      aria-describedby={open ? id : undefined}
    >
      {children}
      <AnimatePresence>
        {open && (
          // Outer span positions (Tailwind translate); inner span animates (Framer transform).
          <span className={`pointer-events-none absolute z-50 ${PLACEMENT[placement] || PLACEMENT.top}`}>
            <motion.span
              {...popover}
              id={id}
              role="tooltip"
              className="block w-max max-w-xs rounded-md bg-navy-900 px-2.5 py-1.5 text-2xs font-medium leading-snug text-white shadow-pop"
            >
              {content}
            </motion.span>
          </span>
        )}
      </AnimatePresence>
    </span>
  );
}
