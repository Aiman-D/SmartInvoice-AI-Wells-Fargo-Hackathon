/** @type {import('tailwindcss').Config} */
// Design tokens — "enterprise light". Use these semantic names in components instead of raw
// Tailwind palette colours (slate-*, indigo-*, …) so the whole UI stays consistent.
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F5F6F8', // page background
        surface: '#FFFFFF', // cards, tables, panels
        subtle: '#F0F2F5', // table headers, hover rows, inset areas
        line: { DEFAULT: '#E2E5EA', strong: '#CBD0D8' }, // borders / dividers
        ink: {
          DEFAULT: '#151A22', // primary text, headings
          2: '#475061', // secondary text, body copy
          3: '#6A7383', // meta text, labels, placeholders
        },
        accent: {
          DEFAULT: '#0D6B6B', // primary actions, active nav, links
          hover: '#0A5757',
          soft: '#E7F2F1', // selected / active backgrounds
          ink: '#0A5757', // text on soft backgrounds
        },
        danger: { DEFAULT: '#B42318', soft: '#FDF0EF' },
        warn: { DEFAULT: '#A15C07', soft: '#FEF6E7' },
        ok: { DEFAULT: '#08743F', soft: '#EBF7F0' },
        info: { DEFAULT: '#1D5BBF', soft: '#EEF4FD' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', '16px'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 24, 40, 0.04)',
        pop: '0 8px 24px rgba(16, 24, 40, 0.12)',
      },
    },
  },
  plugins: [],
};
