// Shared Framer Motion presets so every surface moves the same way.
// Reduced-motion users are handled globally by <MotionConfig reducedMotion="user"> in App.jsx,
// which drops transform animations and keeps opacity fades.

export const EASE_OUT = [0.22, 1, 0.36, 1];

export const DURATION = {
  fast: 0.15,
  base: 0.22,
  slow: 0.32,
};

// Page change inside the workspace
export const pageTransition = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.slow, ease: EASE_OUT } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.12, ease: 'easeIn' } },
};

// Cards and panels entering the page
export const fadeUp = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } },
};

// Popovers, menus, tooltips
export const popover = {
  initial: { opacity: 0, y: 4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: DURATION.fast, ease: EASE_OUT } },
  exit: { opacity: 0, y: 2, scale: 0.98, transition: { duration: 0.1, ease: 'easeIn' } },
};

// Modal dialog
export const dialog = {
  initial: { opacity: 0, y: 12, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14, ease: 'easeIn' } },
};

// Dimmed backdrop behind modals and drawers
export const backdrop = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: DURATION.base } },
  exit: { opacity: 0, transition: { duration: DURATION.fast } },
};

// Left drawer (mobile navigation)
export const drawerLeft = {
  initial: { x: '-100%' },
  animate: { x: 0, transition: { type: 'spring', stiffness: 420, damping: 40 } },
  exit: { x: '-100%', transition: { duration: 0.18, ease: 'easeIn' } },
};

// Small press feedback for buttons
export const pressable = {
  whileTap: { scale: 0.97 },
  transition: { duration: 0.1 },
};
