/** @type {import('tailwindcss').Config} */
// Design tokens — "enterprise light". Use these semantic names in components instead of raw
// Tailwind palette colours (slate-*, indigo-*, …) so the whole UI stays consistent.
// Values live in CSS variables (src/index.css): :root holds the workspace theme, and the
// homepage wraps itself in .theme-midnight to use its own palette with the same names.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: v('canvas'), // page background
        surface: v('surface'), // cards, tables, panels
        subtle: v('subtle'), // table headers, hover rows, inset areas
        line: { DEFAULT: v('line'), strong: v('line-strong') }, // borders / dividers
        ink: {
          DEFAULT: v('ink'), // primary text, headings
          2: v('ink-2'), // secondary text, body copy
          3: v('ink-3'), // meta text, labels, placeholders
        },
        accent: {
          DEFAULT: v('accent'), // primary actions, active nav, links
          hover: v('accent-hover'),
          soft: v('accent-soft'), // selected / active backgrounds
          ink: v('accent-ink'), // text on soft backgrounds
        },
        danger: { DEFAULT: v('danger'), soft: v('danger-soft') },
        warn: { DEFAULT: v('warn'), soft: v('warn-soft') },
        ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
        info: { DEFAULT: v('info'), soft: v('info-soft') },
        // Homepage-only palette extras
        secondary: { DEFAULT: '#0E7C7B', hover: '#0B6665', soft: '#E5F4F3', ink: '#0A5E5D' },
        navy: {
          50: '#EEF2FA',
          100: '#D9E0F0',
          200: '#B7C3DD',
          300: '#8E9DC0',
          400: '#6878A0',
          500: '#4A5A82',
          600: '#334269',
          700: '#233155',
          800: '#172342',
          900: '#0F1933',
          950: '#091126',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', '16px'],
      },
      borderRadius: {
        DEFAULT: 'var(--radius)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
      },
      boxShadow: {
        xs: 'var(--shadow-xs)',
        card: 'var(--shadow-card)',
        raised: 'var(--shadow-raised)',
        pop: 'var(--shadow-pop)',
      },
    },
  },
  plugins: [],
};
