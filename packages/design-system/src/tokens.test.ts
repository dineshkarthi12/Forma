import { describe, expect, it } from "vitest";
import { colors, contrastRatio, cssStylesheet, nativeTheme, palette, tailwindPreset } from "./index";

describe("palette", () => {
  it("matches the brand specification exactly", () => {
    expect(palette).toEqual({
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
    });
  });

  it("contains no purple/violet hues", () => {
    for (const [name, hex] of Object.entries(colors)) {
      const n = parseInt(hex.slice(1), 16);
      const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max - min < 0.08) continue; // near-neutral
      let h = 0;
      if (max === r) h = ((g - b) / (max - min)) % 6;
      else if (max === g) h = (b - r) / (max - min) + 2;
      else h = (r - g) / (max - min) + 4;
      const hue = (h * 60 + 360) % 360;
      expect(hue < 255 || hue > 330, `${name} ${hex} hue ${hue.toFixed(0)}`).toBe(true);
    }
  });
});

describe("accessibility contrast (WCAG 2.1)", () => {
  it("primary and secondary text meet AA (4.5:1) on every surface", () => {
    for (const bg of [colors.bg, colors.surface, colors.surface2]) {
      expect(contrastRatio(colors.text, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(colors.textSecondary, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.textSecondary, colors.surface)).toBeGreaterThanOrEqual(4.5);
    // The brand secondary grey is just under AA on surface2, so a stronger role exists for it.
    expect(contrastRatio(colors.textSecondary, colors.surface2)).toBeLessThan(4.5);
    expect(contrastRatio(colors.textSecondaryStrong, colors.surface2)).toBeGreaterThanOrEqual(4.5);
  });
  it("brand buttons (white on deep teal) meet AAA", () => {
    expect(contrastRatio(colors.textOnBrand, colors.brand)).toBeGreaterThanOrEqual(7);
  });
  it("status colours are readable as text on their soft backgrounds", () => {
    expect(contrastRatio(colors.danger, colors.dangerSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.success, colors.successSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.warning, colors.warningSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.info, colors.infoSoft)).toBeGreaterThanOrEqual(4.5);
  });
  it("muted text is documented as non-essential: meets 2.5:1 only (placeholders, captions)", () => {
    // Muted text fails AA for body copy; the design system restricts it to
    // placeholders and supplementary metadata. This test pins that fact.
    expect(contrastRatio(colors.textMuted, colors.surface)).toBeLessThan(4.5);
    expect(contrastRatio(colors.textMuted, colors.surface)).toBeGreaterThan(2.5);
  });
});

describe("outputs", () => {
  it("emits CSS variables for every colour role", () => {
    const css = cssStylesheet();
    for (const k of Object.keys(colors)) {
      const kebab = k.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
      expect(css).toContain(`--color-${kebab}:`);
      expect(css).toContain(`--rgb-${kebab}:`);
    }
  });
  it("tailwind preset maps colours to CSS variables", () => {
    expect(tailwindPreset.theme.extend.colors["brand"]).toBe("rgb(var(--rgb-brand) / <alpha-value>)");
  });
  it("native theme exposes numeric typography", () => {
    expect(nativeTheme.text.body.fontSize).toBe(15);
    expect(nativeTheme.text.h1.fontWeight).toBe("700");
  });
});
