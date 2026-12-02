import type { Wheel } from "@forma/color-engine";

/**
 * Colour wheel ↔ per-channel offsets. The puck's angle chooses a hue and its
 * distance the strength; channel offsets are m·cos(θ − channelAngle) with
 * R/G/B at 0°/120°/240°, so they always sum to zero (luminance-neutral
 * tint). The master ring (`y`) is independent.
 */
const ANG = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3] as const;

export function puckToWheel(x: number, y: number, range: number, master: number): Wheel {
  const m = Math.min(1, Math.hypot(x, y)) * range;
  const th = Math.atan2(y, x);
  const [r, g, b] = ANG.map((a) => round(m * Math.cos(th - a)));
  return { r: r!, g: g!, b: b!, y: master };
}

export function wheelToPuck(w: Wheel, range: number): { x: number; y: number } {
  // Project the chroma part (offsets minus their mean) back onto the plane.
  const mean = (w.r + w.g + w.b) / 3;
  const r = w.r - mean, g = w.g - mean, b = w.b - mean;
  const x = (r * Math.cos(ANG[0]) + g * Math.cos(ANG[1]) + b * Math.cos(ANG[2])) * (2 / 3);
  const y = (r * Math.sin(ANG[0]) + g * Math.sin(ANG[1]) + b * Math.sin(ANG[2])) * (2 / 3);
  return { x: x / range, y: y / range };
}

const round = (v: number) => Math.round(v * 10000) / 10000;
