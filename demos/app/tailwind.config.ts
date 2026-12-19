import type { Config } from "tailwindcss"
import plugin from "tailwindcss/plugin"
import tailwindcssAnimate from "tailwindcss-animate"

// Tailwind 3.3 lacks the 3.4 `size-*` utility that the shadcn primitives use.
const sizeUtility = plugin(({ matchUtilities, theme }) => {
  matchUtilities(
    { size: (value: string) => ({ width: value, height: value }) },
    { values: theme("spacing") }
  )
})

const hsl = (token: string) => `hsl(var(--${token}) / <alpha-value>)`

const config = {
  darkMode: ["class"],
  // Route sources live beside app/ (app/ only holds re-export stubs), so
  // scan the whole project and exclude generated/vendor folders.
  content: [
    './**/*.{ts,tsx}',
    '!./node_modules/**',
    '!./.next/**',
    '!./.next-*/**',
    '!./coverage/**',
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: { DEFAULT: "1rem", sm: "1.5rem", lg: "2rem" },
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        display: ["Plus Jakarta Sans", "Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
      },
      fontSize: {
        // Fluid display sizes for brand moments; body text stays fixed.
        "display-xl": ["clamp(2.5rem, 6.2vw + 1rem, 4.75rem)", { lineHeight: "1.04", letterSpacing: "-0.03em", fontWeight: "800" }],
        "display-lg": ["clamp(2rem, 3.6vw + 1rem, 3.25rem)", { lineHeight: "1.08", letterSpacing: "-0.025em", fontWeight: "800" }],
        "display-md": ["clamp(1.625rem, 2vw + 1rem, 2.25rem)", { lineHeight: "1.15", letterSpacing: "-0.02em", fontWeight: "700" }],
      },
      colors: {
        border: hsl("border"),
        input: hsl("input"),
        ring: hsl("ring"),
        background: hsl("background"),
        foreground: hsl("foreground"),
        link: hsl("link"),
        surface: {
          DEFAULT: hsl("card"),
          2: hsl("surface-2"),
        },
        primary: {
          DEFAULT: hsl("primary"),
          foreground: hsl("primary-foreground"),
        },
        secondary: {
          DEFAULT: hsl("secondary"),
          foreground: hsl("secondary-foreground"),
        },
        destructive: {
          DEFAULT: hsl("destructive"),
          foreground: hsl("destructive-foreground"),
        },
        muted: {
          DEFAULT: hsl("muted"),
          foreground: hsl("muted-foreground"),
        },
        accent: {
          DEFAULT: hsl("accent"),
          foreground: hsl("accent-foreground"),
        },
        popover: {
          DEFAULT: hsl("popover"),
          foreground: hsl("popover-foreground"),
        },
        card: {
          DEFAULT: hsl("card"),
          foreground: hsl("card-foreground"),
        },
        success: hsl("success"),
        warning: hsl("warning"),
        info: hsl("info"),
        brand: {
          navy: hsl("brand-navy"),
          blue: hsl("brand-blue"),
          electric: hsl("brand-electric"),
          violet: hsl("brand-violet"),
          teal: hsl("brand-teal"),
          amber: hsl("brand-amber"),
          coral: hsl("brand-coral"),
        },
      },
      borderRadius: {
        // Cards 16px, controls 12px, small marks 6px (xl/2xl/3xl keep defaults).
        lg: "var(--radius)",
        md: "calc(var(--radius) - 4px)",
        sm: "calc(var(--radius) - 10px)",
      },
      opacity: {
        8: "0.08",
        12: "0.12",
      },
      // Touch-target and dynamic-viewport sizes (built into Tailwind 3.4+).
      minHeight: {
        10: "2.5rem",
        11: "2.75rem",
        12: "3rem",
        14: "3.5rem",
        dvh: "100dvh",
      },
      height: {
        dvh: "100dvh",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },
      transitionTimingFunction: {
        out: "var(--ease-out)",
        in: "var(--ease-in)",
      },
      transitionDuration: {
        1: "120ms",
        2: "200ms",
        3: "320ms",
        4: "600ms",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "none" },
        },
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "ribbon-drift": {
          "0%, 100%": { transform: "translate3d(0, 0, 0) rotate(0deg)" },
          "50%": { transform: "translate3d(-2.5%, 1.5%, 0) rotate(-1.5deg)" },
        },
        "ribbon-drift-alt": {
          "0%, 100%": { transform: "translate3d(0, 0, 0) rotate(0deg)" },
          "50%": { transform: "translate3d(2%, -2%, 0) rotate(1.2deg)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        "check-draw": {
          from: { strokeDashoffset: "24" },
          to: { strokeDashoffset: "0" },
        },
        "grow-x": {
          from: { transform: "scaleX(0)" },
          to: { transform: "scaleX(1)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-up": "fade-up 320ms var(--ease-out) both",
        "fade-in": "fade-in 200ms var(--ease-out) both",
        "ribbon-drift": "ribbon-drift 18s ease-in-out infinite",
        "ribbon-drift-alt": "ribbon-drift-alt 22s ease-in-out infinite",
        float: "float 6s ease-in-out infinite",
        "check-draw": "check-draw 420ms var(--ease-out) 120ms both",
        "grow-x": "grow-x 600ms var(--ease-out) both",
      },
    },
  },
  plugins: [tailwindcssAnimate, sizeUtility],
} satisfies Config

export default config
