/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        space: { 950: '#030614', 900: '#070d24', 800: '#0c1638', 700: '#13214f' },
        cyan: { glow: '#38e1ff' },
      },
      fontFamily: {
        display: ['"Baloo 2"', 'system-ui', 'sans-serif'],
        body: ['Nunito', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 24px rgba(56, 225, 255, 0.35)',
      },
    },
  },
  plugins: [],
};
