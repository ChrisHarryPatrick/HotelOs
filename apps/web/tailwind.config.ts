import type { Config } from 'tailwindcss';

// Every colour is a CSS variable (see globals.css), so the whole app is themed from one place.
const scale = (name: string) =>
  Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map(n => [n, `rgb(var(--${name}-${n}) / <alpha-value>)`]));

const ink = scale('ink');
const brand = scale('brand');
const clay = scale('clay');
const brick = scale('brick');
const ochre = scale('ochre');
const steel = scale('steel');
const plum = scale('plum');

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Older screens use Tailwind's colour names; each points at the palette above so there is no rainbow left
        slate: ink, gray: ink, brand, green: brand, emerald: brand, orange: clay, red: brick, rose: brick,
        amber: ochre, yellow: ochre, blue: steel, sky: steel, cyan: steel, teal: steel, indigo: steel,
        purple: plum, violet: plum, fuchsia: plum,
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        line: 'rgb(var(--line) / <alpha-value>)',
      },
      borderColor: { slate: { 100: 'rgb(var(--line) / <alpha-value>)' }, DEFAULT: 'rgb(var(--line) / <alpha-value>)' },
      fontFamily: {
        sans: ['var(--font-sans)', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: { md: '5px', lg: '7px', xl: '10px', '2xl': '14px' },
      boxShadow: {
        sm: '0 1px 2px rgb(var(--ink-900) / 0.04)',
        DEFAULT: '0 1px 3px rgb(var(--ink-900) / 0.07)',
        md: '0 4px 14px -4px rgb(var(--ink-900) / 0.10)',
        xl: '0 18px 40px -16px rgb(var(--ink-900) / 0.24)',
        '2xl': '0 30px 70px -24px rgb(var(--ink-900) / 0.34)',
      },
    },
  },
  plugins: [],
};

export default config;
