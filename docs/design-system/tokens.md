# Design tokens

Source: `packages/design-system/src/tokens.ts`. Outputs:

- `dist/tokens.css` — CSS variables (`--color-*`, `--rgb-*`, `--radius-*`, …) for web and desktop
- `tailwindPreset` — Tailwind 3 preset mapping utilities to the variables (`bg-brand`, `text-text-secondary`, `rounded-md`, `shadow-sm`…)
- `nativeTheme` — numeric values for React Native

Brand palette (fixed): Deep Teal #073F3B · Secondary Teal #087F75 · Accent Mint #20BFA5 ·
Soft Mint #DDF3EE · Background #F7F9F8 · Surface #FFFFFF · Surface 2 #F0F3F2 ·
Border #E2E8E6 · Text #242C2B · Text secondary #687370 · Text muted #929D99.

Accessibility rules enforced by tests:

- Primary text ≥ 4.5:1 on every surface; white on Deep Teal ≥ 7:1.
- `textSecondary` passes AA on bg/surface but not on surface2 → use `textSecondaryStrong` (#5E6966) there.
- `textMuted` (2.9:1) is for placeholders and non-essential metadata only.
- No purple/violet hues anywhere in the palette (tested).
- Mobile touch targets ≥ 44 pt (`sizes.touchTarget`).
