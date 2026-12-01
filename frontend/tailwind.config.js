import tailwindcssAnimate from 'tailwindcss-animate'

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: {
      center: true,
      padding: '1.5rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
          soft: 'hsl(var(--primary-soft))',
        },
        panel: {
          DEFAULT: 'hsl(var(--panel))',
          border: 'hsl(var(--panel-border))',
          foreground: 'hsl(var(--panel-foreground))',
        },
        kpi: {
          border: 'hsl(var(--kpi-border))',
          revenue: {
            surface: 'hsl(var(--kpi-revenue-surface))',
            ink: 'hsl(var(--kpi-revenue-ink))',
          },
          orders: {
            surface: 'hsl(var(--kpi-orders-surface))',
            ink: 'hsl(var(--kpi-orders-ink))',
          },
          customers: {
            surface: 'hsl(var(--kpi-customers-surface))',
            ink: 'hsl(var(--kpi-customers-ink))',
          },
          conversion: {
            surface: 'hsl(var(--kpi-conversion-surface))',
            ink: 'hsl(var(--kpi-conversion-ink))',
          },
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar))',
          foreground: 'hsl(var(--sidebar-foreground))',
          muted: 'hsl(var(--sidebar-muted))',
          heading: 'hsl(var(--sidebar-heading))',
          accent: 'hsl(var(--sidebar-accent))',
          border: 'hsl(var(--sidebar-border))',
        },
        // Declared flat rather than nested under `sidebar.hover`, so the
        // `hover:bg-sidebar-hover` utility (used by .nav-link in index.css)
        // resolves even when a cached config is in play.
        'sidebar-hover': 'hsl(var(--sidebar-hover))',
        'sidebar-active-text': 'hsl(var(--sidebar-active-text))',
        'sidebar-active-accent': 'hsl(var(--sidebar-active-accent))',
        'sidebar-brand': 'hsl(var(--sidebar-brand))',
        'sidebar-brand-hover': 'hsl(var(--sidebar-brand-hover))',
        chart: {
          1: 'hsl(var(--chart-1))',
          2: 'hsl(var(--chart-2))',
          3: 'hsl(var(--chart-3))',
          4: 'hsl(var(--chart-4))',
          5: 'hsl(var(--chart-5))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(15 23 42 / 0.05), 0 2px 4px -1px rgb(15 23 42 / 0.06)',
        'card-hover': '0 6px 16px -4px rgb(15 23 42 / 0.12), 0 2px 6px -2px rgb(15 23 42 / 0.06)',
        popover: '0 10px 30px -6px rgb(15 23 42 / 0.14), 0 2px 6px -2px rgb(15 23 42 / 0.06)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'fade-in': 'fade-in 0.3s ease-out both',
      },
    },
  },
  plugins: [tailwindcssAnimate],
}
