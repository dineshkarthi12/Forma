import { colors, radius, shadows, spacing, typography, motion, elevation } from "./tokens";

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/\./g, "_").toLowerCase();

/** Flat map of CSS custom properties (`--forma-*`) generated from the tokens. */
export function cssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(colors)) vars[`--color-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(radius)) vars[`--radius-${kebab(k)}`] = `${v}px`;
  for (const [k, v] of Object.entries(shadows)) vars[`--shadow-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(spacing)) vars[`--space-${kebab(String(k))}`] = `${v}px`;
  for (const [k, v] of Object.entries(motion.duration)) vars[`--duration-${kebab(k)}`] = `${v}ms`;
  for (const [k, v] of Object.entries(motion.easing)) vars[`--ease-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(elevation)) vars[`--z-${kebab(k)}`] = String(v);
  vars["--font-sans"] = typography.fontFamily.sans;
  vars["--font-mono"] = typography.fontFamily.mono;
  return vars;
}

/** `:root { ... }` stylesheet text, plus colour values as space-separated RGB channels for Tailwind alpha. */
export function cssStylesheet(): string {
  const vars = cssVariables();
  const lines = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`);
  for (const [k, v] of Object.entries(colors)) {
    const { r, g, b } = hexToRgb(v);
    lines.push(`  --rgb-${kebab(k)}: ${r} ${g} ${b};`);
  }
  return `/* Generated from @forma/design-system tokens. Do not edit by hand. */\n:root {\n${lines.join("\n")}\n  color-scheme: light;\n}\n`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`Invalid hex colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
