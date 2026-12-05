/** @type {import('tailwindcss').Config} */
// SmartInvoice AI design tokens — "Midnight ledger".
// Use these semantic names in components instead of raw Tailwind palette colours (slate-*, indigo-*, …).
// The names below are stable: existing pages pick up palette changes automatically.
// Full guidance lives in STYLEGUIDE.md.
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Surfaces — light-first: warm ivory canvas, white content, navy frame only for the sidebar
        paper: '#EFEBE3', // neutral document-viewer canvas
        canvas: '#FAF8F4', // warm ivory page background behind white surfaces
        surface: '#FFFFFF', // cards, tables, panels, popovers
        subtle: '#F4F1EA', // warm inset: table headers, hover rows, inset areas, code blocks
        line: { DEFAULT: '#E7E2D9', strong: '#D5CDBF' }, // warm grey borders / dividers

        // Text
        ink: {
          DEFAULT: '#0B1530', // headings, primary text
          2: '#3D4862', // body copy, secondary text
          3: '#5C6680', // labels, meta, placeholders (5.7:1 on white, 5.1:1 on subtle)
        },

        // Primary — sapphire blue for actions, links, active states
        accent: {
          DEFAULT: '#2251D1',
          hover: '#1B43B4',
          soft: '#ECF1FD', // selected / active backgrounds
          ink: '#183C9E', // text on soft backgrounds
        },
        // Secondary — deep teal for supporting highlights and data accents
        secondary: {
          DEFAULT: '#0E7C7B',
          hover: '#0B6665',
          soft: '#E5F4F3',
          ink: '#0A5E5D',
        },

        // Application frame (sidebar, dark surfaces)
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

        // Generic status
        danger: { DEFAULT: '#C2261C', soft: '#FDF1F0' },
        warn: { DEFAULT: '#A65B00', soft: '#FFF6E6' },
        ok: { DEFAULT: '#0A7A45', soft: '#E9F7EF' },
        info: { DEFAULT: '#0B6FA4', soft: '#E9F4FB' },

        // Invoice classification outcomes (always pair DEFAULT text with the soft background)
        cls: {
          authorised: { DEFAULT: '#0A7A45', soft: '#E9F7EF', dot: '#12A15E' },
          wnd: { DEFAULT: '#4A5670', soft: '#EEF1F6', dot: '#7C88A2' }, // Work not done
          dispute: { DEFAULT: '#C2261C', soft: '#FDF1F0', dot: '#E0483D' },
          review: { DEFAULT: '#A65B00', soft: '#FFF6E6', dot: '#E08A12' }, // Need Review
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', '16px'],
        display: ['28px', { lineHeight: '34px', letterSpacing: '-0.022em', fontWeight: '600' }],
        title: ['20px', { lineHeight: '28px', letterSpacing: '-0.015em', fontWeight: '600' }],
      },
      borderRadius: {
        DEFAULT: '6px', // badges, small chips
        md: '8px', // controls: buttons, inputs, selects
        lg: '12px', // cards, panels, tables (rounded-xl stays 12px too)
        // rounded-2xl (16px, Tailwind default): modals, drawers, large feature surfaces
      },
      boxShadow: {
        xs: '0 1px 2px rgba(11, 21, 48, 0.05)',
        card: '0 1px 2px rgba(11, 21, 48, 0.04), 0 1px 3px rgba(11, 21, 48, 0.04)',
        raised: '0 8px 24px -8px rgba(11, 21, 48, 0.14), 0 2px 6px -2px rgba(11, 21, 48, 0.06)',
        pop: '0 20px 48px -12px rgba(11, 21, 48, 0.28), 0 4px 12px -4px rgba(11, 21, 48, 0.08)',
        'inset-top': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.14)',
        'glow-accent': '0 0 0 1px rgba(34, 81, 209, 0.35), 0 6px 18px -6px rgba(34, 81, 209, 0.55)',
      },
      backgroundImage: {
        // Used sparingly: brand mark, primary emphasis, sidebar frame
        'brand-gradient': 'linear-gradient(135deg, #3B6CF0 0%, #2251D1 45%, #0E7C7B 100%)',
        'navy-gradient': 'linear-gradient(180deg, #0F1933 0%, #091126 100%)',
        'avatar-gradient': 'linear-gradient(135deg, #3B6CF0 0%, #0E7C7B 100%)',
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(1)', opacity: '0.55' },
          '80%, 100%': { transform: 'scale(2.4)', opacity: '0' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.6s ease-in-out infinite',
        'pulse-ring': 'pulse-ring 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite',
      },
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
