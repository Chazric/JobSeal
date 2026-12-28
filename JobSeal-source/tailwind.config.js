/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontSize: {
        xs: ['0.9375rem', '1.3rem'],
        sm: ['1rem', '1.45rem'],
        base: ['1.0625rem', '1.55rem'],
      },
      colors: {
        navy: { 950: '#030b24', 900: '#06143d', 800: '#0a1f5c', 700: '#102c7d' },
        brand: { DEFAULT: '#1e6fff', light: '#29a3ff', dark: '#1550c4' },
        pin: '#f59e0b',
      },
    },
  },
  plugins: [],
};
