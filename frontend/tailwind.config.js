/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50:  '#e8ecf5',
          100: '#c5ceea',
          200: '#9facda',
          300: '#7589c9',
          400: '#566fbd',
          500: '#3855b0',
          600: '#2e4a9e',
          700: '#233c88',
          800: '#1a2e6e',
          900: '#0f1e50',
          950: '#0a1333',
        },
        copper: {
          50:  '#fdf3e8',
          100: '#fae0c1',
          200: '#f5c083',
          300: '#f0a04a',
          400: '#e8853a',
          500: '#c07b3e',
          600: '#a86630',
          700: '#8a5128',
          800: '#6e3d20',
          900: '#532e18',
        },
        brand: {
          bg:      '#f5f3ef',   // milky warm-white page background
          surface: '#ffffff',   // card / panel surface
          dark:    '#0f1629',   // sidebar deep bg
          navy:    '#1e2d4d',   // sidebar / navbar bg
          light:   '#2a3f6a',   // sidebar active/hover bg
          copper:  '#c07b3e',   // primary accent
          orange:  '#e8953a',   // hover accent
          gold:    '#f0a84a',   // highlight
          border:  '#e4e1da',   // subtle border on light surfaces
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
}
