import { colors, radius, sizes, spacing, typography } from "./tokens";

/**
 * React Native theme. RN has no CSS variables, so values are emitted directly.
 * Font weights are strings as RN requires.
 */
export const nativeTheme = {
  colors,
  spacing,
  radius,
  sizes,
  text: Object.fromEntries(
    Object.entries(typography.scale).map(([k, [fontSize, lineHeight, letterSpacing, weight]]) => [
      k,
      {
        fontSize,
        lineHeight,
        letterSpacing: letterSpacing * fontSize,
        fontWeight: String(weight) as "400" | "500" | "600" | "700",
      },
    ]),
  ) as Record<keyof typeof typography.scale, {
    fontSize: number;
    lineHeight: number;
    letterSpacing: number;
    fontWeight: "400" | "500" | "600" | "700";
  }>,
  shadow: {
    sm: { shadowColor: "#10211F", shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    md: { shadowColor: "#10211F", shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  },
} as const;

export type NativeTheme = typeof nativeTheme;
