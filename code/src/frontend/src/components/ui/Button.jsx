import React, { forwardRef } from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';

// One primary action per area; secondary for everything else.
const VARIANTS = {
  primary:
    'bg-accent text-white border border-accent shadow-xs shadow-inset-top hover:bg-accent-hover hover:border-accent-hover',
  secondary: 'bg-surface text-ink border border-line-strong shadow-xs hover:bg-subtle hover:border-ink-3/40',
  ghost: 'bg-transparent text-ink-2 border border-transparent hover:bg-subtle hover:text-ink',
  danger: 'bg-surface text-danger border border-line-strong shadow-xs hover:bg-danger-soft hover:border-danger/40',
  'danger-solid': 'bg-danger text-white border border-danger shadow-xs shadow-inset-top hover:bg-danger/90',
  // kept for backwards compatibility — renders as a primary action
  emerald:
    'bg-accent text-white border border-accent shadow-xs shadow-inset-top hover:bg-accent-hover hover:border-accent-hover',
};

const SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-10 px-4 text-sm gap-2',
};

const ICON_ONLY = { xs: 'w-7 px-0', sm: 'w-8 px-0', md: 'w-9 px-0', lg: 'w-10 px-0' };

export const Button = forwardRef(function Button(
  {
    children,
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    iconOnly = false,
    className = '',
    ...props
  },
  ref
) {
  const inactive = disabled || loading;
  return (
    <motion.button
      ref={ref}
      disabled={inactive}
      aria-busy={loading || undefined}
      whileTap={inactive ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.1 }}
      className={`inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 ${
        VARIANTS[variant] || VARIANTS.primary
      } ${SIZES[size] || SIZES.md} ${iconOnly ? ICON_ONLY[size] || ICON_ONLY.md : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
      {children}
    </motion.button>
  );
});
