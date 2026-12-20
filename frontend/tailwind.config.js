/**
 * Pokémon Battle Simulator — design-token layer.
 * Semantic tokens are backed by CSS variables in src/index.css, so switching
 * theme is a single `data-theme` attribute flip. Adapted from the
 * pokemonbuilder.app reference design system (Neon Sticker).
 */
const themeColor = (name) => ({ opacityValue }) => {
    if (opacityValue === undefined || String(opacityValue).startsWith('var(')) {
        return `var(${name})`;
    }
    const pct = Math.round(parseFloat(opacityValue) * 1000) / 10;
    return `color-mix(in srgb, var(${name}) ${pct}%, transparent)`;
};

/** @type {import('tailwindcss').Config} */
export default {
    content: [
        './index.html',
        './src/**/*.{js,ts,jsx,tsx}',
    ],
    corePlugins: {
        // Our hand-written CSS already resets and styles base elements; Tailwind's
        // preflight would strip those and silently restyle 4.5k lines of CSS.
        preflight: false,
    },
    theme: {
        screens: {
            sm: '640px',
            md: '768px',
            lg: '1024px',
            xl: '1280px',
            '2xl': '1536px',
        },
        extend: {
            colors: {
                primary: themeColor('--color-primary'),
                'primary-soft': themeColor('--color-primary-soft'),
                accent: themeColor('--color-accent'),
                'accent-soft': themeColor('--color-accent-soft'),
                bg: themeColor('--color-bg'),
                surface: themeColor('--color-surface'),
                'surface-raised': themeColor('--color-surface-raised'),
                'surface-hover': themeColor('--color-surface-hover'),
                'surface-active': themeColor('--color-surface-active'),
                'surface-elevated': themeColor('--color-surface-elevated'),
                'on-primary': themeColor('--color-on-primary'),
                fg: themeColor('--color-fg'),
                'fg-secondary': themeColor('--color-fg-secondary'),
                muted: themeColor('--color-muted'),
                inverse: themeColor('--color-inverse'),
                'on-inverse': themeColor('--color-on-inverse'),
                border: themeColor('--color-border'),
                'border-strong': themeColor('--color-border-strong'),
                success: themeColor('--color-success'),
                danger: themeColor('--color-danger'),
                warning: themeColor('--color-warning'),
                info: themeColor('--color-info'),
            },
            textColor: {
                primary: themeColor('--color-primary-text'),
            },
            fontFamily: {
                heading: ['Unbounded', 'Space Grotesk', 'system-ui', 'sans-serif'],
                sans: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
                display: ['JetBrains Mono', 'ui-monospace', 'monospace'],
                mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
                pixel: ['JetBrains Mono', 'ui-monospace', 'monospace'],
            },
            fontSize: {
                '2xs': ['var(--text-2xs)', { lineHeight: '1.35' }],
                xs: ['var(--text-xs)', { lineHeight: '1.4' }],
                sm: ['var(--text-sm)', { lineHeight: '1.45' }],
                base: ['var(--text-base)', { lineHeight: '1.5' }],
                md: ['var(--text-md)', { lineHeight: '1.45' }],
                lg: ['var(--text-lg)', { lineHeight: '1.35' }],
                xl: ['var(--text-xl)', { lineHeight: '1.25' }],
                '2xl': ['var(--text-2xl)', { lineHeight: '1.15' }],
                '3xl': ['var(--text-3xl)', { lineHeight: '1.1' }],
            },
            fontWeight: {
                normal: 'var(--weight-regular)',
                medium: 'var(--weight-medium)',
                semibold: 'var(--weight-semibold)',
                bold: 'var(--weight-semibold)',
                extrabold: 'var(--weight-semibold)',
                black: 'var(--weight-semibold)',
            },
            borderRadius: {
                DEFAULT: 'var(--radius-sm)',
                sm: 'var(--radius-sm)',
                md: 'var(--radius-sm)',
                lg: 'var(--radius-md)',
                xl: 'var(--radius-lg)',
                '2xl': 'var(--radius-lg)',
                '3xl': 'var(--radius-xl)',
                full: 'var(--radius-full)',
            },
            boxShadow: {
                DEFAULT: 'var(--elevation-1)',
                sm: 'var(--elevation-1)',
                md: 'var(--elevation-2)',
                lg: 'var(--elevation-3)',
                xl: 'var(--elevation-4)',
                '2xl': 'var(--elevation-4)',
                inner: 'none',
            },
            transitionProperty: {
                all: 'color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, translate, scale, rotate, filter',
            },
            transitionTimingFunction: {
                DEFAULT: 'var(--ease-smooth)',
            },
            transitionDuration: {
                DEFAULT: 'var(--duration-fast)',
            },
            keyframes: {
                'fade-in': {
                    from: { opacity: '0', transform: 'scale(0.95)' },
                    to: { opacity: '1', transform: 'scale(1)' },
                },
                'scale-in': {
                    from: { opacity: '0', transform: 'scale(0.9)' },
                    to: { opacity: '1', transform: 'scale(1)' },
                },
                'slide-up': {
                    from: { opacity: '0', transform: 'translateY(20px)' },
                    to: { opacity: '1', transform: 'translateY(0)' },
                },
                shimmer: {
                    '100%': { transform: 'translateX(100%)' },
                },
                'fade-in-out': {
                    '0%': { opacity: '0', transform: 'translateY(-8px)' },
                    '15%, 85%': { opacity: '1', transform: 'translateY(0)' },
                    '100%': { opacity: '0', transform: 'translateY(-8px)' },
                },
            },
            animation: {
                'fade-in': 'fade-in var(--duration-slow) var(--ease-out) forwards',
                'scale-in': 'scale-in var(--duration-slow) var(--ease-out) forwards',
                'slide-up': 'slide-up var(--duration-entrance) var(--ease-out) forwards',
                shimmer: 'shimmer 1.5s infinite',
                'fade-in-out': 'fade-in-out 3s var(--ease-out) forwards',
            },
        },
    },
    future: {
        hoverOnlyWhenSupported: true,
    },
    plugins: [],
};
