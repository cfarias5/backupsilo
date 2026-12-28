/** @type {import('tailwindcss').Config} */
const rgb = (v) => `rgb(var(${v}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Superficies: variables CSS que cambian con data-theme
        vault: {
          950: rgb('--vault-950'),
          900: rgb('--vault-900'),
          800: rgb('--vault-800'),
          700: rgb('--vault-700'),
          600: rgb('--vault-600'),
        },
        // Paleta slate redefinida (se invierte semánticamente en tema claro)
        slate: {
          50: rgb('--slate-50'),
          100: rgb('--slate-100'),
          200: rgb('--slate-200'),
          300: rgb('--slate-300'),
          400: rgb('--slate-400'),
          500: rgb('--slate-500'),
          600: rgb('--slate-600'),
          700: rgb('--slate-700'),
          800: rgb('--slate-800'),
          900: rgb('--slate-900'),
          950: rgb('--slate-950'),
        },
        accent: {
          DEFAULT: rgb('--accent'),
          light: rgb('--accent-light'),
          cyan: rgb('--accent-cyan'),
        },
      },
      boxShadow: {
        glow: '0 0 40px rgba(139, 92, 246, 0.15)',
        'glow-sm': '0 0 20px rgba(139, 92, 246, 0.12)',
      },
    },
  },
  plugins: [],
};
