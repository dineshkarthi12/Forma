import { breakpoints, colors, elevation, motion, radius, shadows, typography } from "./tokens";

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/**
 * Tailwind CSS (v3) preset. Colours resolve to CSS variables so alpha modifiers
 * (`bg-brand/10`) work and every app shares one definition.
 */
export const tailwindPreset = {
  theme: {
    screens: Object.fromEntries(Object.entries(breakpoints).map(([k, v]) => [k, `${v}px`])),
    extend: {
      colors: Object.fromEntries(
        Object.keys(colors).map((k) => [kebab(k), `rgb(var(--rgb-${kebab(k)}) / <alpha-value>)`]),
      ),
      fontFamily: {
        sans: ["var(--font-inter)", ...typography.fontFamily.sans.split(",").map((s) => s.trim())],
        mono: typography.fontFamily.mono.split(",").map((s) => s.trim()),
      },
      fontSize: Object.fromEntries(
        Object.entries(typography.scale).map(([k, [size, lh, ls, weight]]) => [
          kebab(k),
          [`${size}px`, { lineHeight: `${lh}px`, letterSpacing: `${ls}em`, fontWeight: String(weight) }],
        ]),
      ),
      borderRadius: Object.fromEntries(Object.entries(radius).map(([k, v]) => [k, `${v}px`])),
      boxShadow: { ...shadows },
      zIndex: Object.fromEntries(Object.entries(elevation).map(([k, v]) => [k, String(v)])),
      transitionDuration: Object.fromEntries(Object.entries(motion.duration).map(([k, v]) => [k, `${v}ms`])),
      transitionTimingFunction: { ...motion.easing },
    },
  },
};
