/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        navy: { 950: '#030b24', 900: '#06143d', 800: '#0a1f5c', 700: '#102c7d' },
        brand: { DEFAULT: '#1e6fff', light: '#29a3ff', dark: '#1550c4' },
        pin: '#f59e0b',
      },
    },
  },
  plugins: [],
};
