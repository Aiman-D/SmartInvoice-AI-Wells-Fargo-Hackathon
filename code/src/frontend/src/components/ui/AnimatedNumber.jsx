import React, { useEffect, useRef, useState } from 'react';
import { animate, useInView, useReducedMotion } from 'framer-motion';

// Counts up from the previous value to `value` when it scrolls into view.
// `format(n)` renders the number (e.g. percentages, currency). Reduced motion shows the final value.
// Non-numeric values (null, 'n/a') render through `fallback`.
export function AnimatedNumber({ value, format = (n) => Math.round(n).toLocaleString(), duration = 0.9, fallback = '—', className = '' }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const reduce = useReducedMotion();
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [display, setDisplay] = useState(numeric && reduce ? value : 0);
  const from = useRef(0);

  useEffect(() => {
    if (!numeric) return undefined;
    if (reduce) {
      setDisplay(value);
      from.current = value;
      return undefined;
    }
    if (!inView) return undefined;
    const controls = animate(from.current, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setDisplay(v),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, numeric, inView, reduce, duration]);

  return (
    <span ref={ref} className={`tabular ${className}`}>
      {numeric ? format(display) : fallback}
    </span>
  );
}
