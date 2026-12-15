/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        arabic: ['Cairo', 'Segoe UI', 'Tahoma', 'Arial', 'sans-serif'],
      },
      colors: {
        navy: {
          DEFAULT: '#1B365D',
          dark: '#112440',
          light: '#2C5282',
        },
      },
    },
  },
  plugins: [],
};
