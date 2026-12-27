/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#FAF9F6',
        ink: '#0F172A',
        saffron: '#D97706',
        emeraldSafe: '#059669',
        sosRed: '#DC2626',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Noto Sans Devanagari',
          'Mangal',
          'Roboto',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
