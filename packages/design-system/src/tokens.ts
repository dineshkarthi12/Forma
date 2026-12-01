/**
 * FORMA design tokens — the single source of visual truth for web, desktop and mobile.
 *
 * Rules:
 *  - Light UI only. No purple/violet accents.
 *  - Screens never hard-code colours/spacing; they consume these tokens
 *    (CSS variables on web/desktop, `nativeTheme` on mobile).
 */

export const palette = {
  deepTeal: "#073F3B",
  secondaryTeal: "#087F75",
  accentMint: "#20BFA5",
  softMint: "#DDF3EE",
  background: "#F7F9F8",
  surface: "#FFFFFF",
  surfaceSecondary: "#F0F3F2",
  border: "#E2E8E6",
  textPrimary: "#242C2B",
  textSecondary: "#687370",
  textMuted: "#929D99",
} as const;

/** Status colours chosen to sit beside the teal palette without introducing violet. */
export const statusPalette = {
  success: "#127049",
  successSoft: "#E3F4EC",
  warning: "#8F5300",
  warningSoft: "#FBF0DC",
  danger: "#B3301F",
  dangerSoft: "#FBE7E4",
  info: "#1B62A0",
  infoSoft: "#E3EEF8",
} as const;

/** Semantic roles. Components reference roles, not raw palette entries. */
export const colors = {
  bg: palette.background,
  surface: palette.surface,
  surface2: palette.surfaceSecondary,
  border: palette.border,
  borderStrong: "#CBD5D2",
  text: palette.textPrimary,
  textSecondary: palette.textSecondary,
  /** Secondary text on `surface2`: #687370 only reaches 4.40:1 there, below WCAG AA. */
  textSecondaryStrong: "#5E6966",
  textMuted: palette.textMuted,
  textOnBrand: "#FFFFFF",
  brand: palette.deepTeal,
  brandHover: "#0A524C",
  brand2: palette.secondaryTeal,
  accent: palette.accentMint,
  accentSoft: palette.softMint,
  focus: palette.accentMint,
  /** Canvas backdrop behind images/video in editors (neutral so it does not bias colour judgement). */
  canvas: "#E9EDEC",
  ...statusPalette,
} as const;

export type ColorRole = keyof typeof colors;

export const typography = {
  fontFamily: {
    sans: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
  /** [fontSize px, lineHeight px, letterSpacing em, weight] */
  scale: {
    display: [56, 60, -0.03, 700],
    h1: [40, 46, -0.025, 700],
    h2: [30, 36, -0.02, 650],
    h3: [22, 28, -0.015, 600],
    h4: [17, 24, -0.01, 600],
    body: [15, 24, 0, 400],
    bodySm: [13, 20, 0, 400],
    label: [12, 16, 0.01, 500],
    caption: [11, 14, 0.02, 500],
    /** Dense editor panels (desktop/web workspaces). */
    panel: [12, 16, 0, 400],
  },
} as const satisfies {
  fontFamily: Record<string, string>;
  scale: Record<string, readonly [number, number, number, number]>;
};

export type TypeStep = keyof typeof typography.scale;

/** 4px base grid. */
export const spacing = {
  0: 0,
  0.5: 2,
  1: 4,
  1.5: 6,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  20: 80,
  24: 96,
} as const;

export const radius = {
  none: 0,
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  "2xl": 24,
  full: 9999,
} as const;

export const shadows = {
  none: "none",
  xs: "0 1px 2px rgba(16, 33, 31, 0.06)",
  sm: "0 1px 3px rgba(16, 33, 31, 0.08), 0 1px 2px rgba(16, 33, 31, 0.04)",
  md: "0 4px 12px rgba(16, 33, 31, 0.08), 0 1px 3px rgba(16, 33, 31, 0.05)",
  lg: "0 12px 32px rgba(16, 33, 31, 0.10), 0 2px 6px rgba(16, 33, 31, 0.05)",
  focus: "0 0 0 3px rgba(32, 191, 165, 0.35)",
} as const;

export const borders = {
  hairline: 1,
  thick: 2,
} as const;

/** Elevation = z-index layers. */
export const elevation = {
  base: 0,
  panel: 10,
  sticky: 20,
  dropdown: 30,
  overlay: 40,
  dialog: 50,
  toast: 60,
  tooltip: 70,
} as const;

export const motion = {
  duration: { instant: 80, fast: 140, base: 200, slow: 320 },
  easing: {
    standard: "cubic-bezier(0.2, 0, 0, 1)",
    emphasized: "cubic-bezier(0.3, 0, 0, 1)",
    exit: "cubic-bezier(0.4, 0, 1, 1)",
  },
} as const;

export const breakpoints = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
} as const;

/** Component sizing (heights in px). Editor controls are denser than marketing controls. */
export const sizes = {
  control: { xs: 24, sm: 30, md: 36, lg: 44 },
  /** Minimum touch target on mobile (WCAG 2.5.5 / platform HIG). */
  touchTarget: 44,
  icon: { sm: 14, md: 16, lg: 20, xl: 24 },
  appSidebar: 232,
  appSidebarCollapsed: 64,
  editorPanel: 280,
  toolbar: 44,
  statusBar: 26,
} as const;

export const tokens = {
  palette,
  colors,
  typography,
  spacing,
  radius,
  shadows,
  borders,
  elevation,
  motion,
  breakpoints,
  sizes,
} as const;

export type Tokens = typeof tokens;
