import { computeHistogram, meanLinearLuminance } from "@forma/color-engine";
import type { PhotoEdit, RgbaImage } from "./types";

/**
 * Suggests basic tone settings from image statistics: exposure toward a
 * mid-grey mean, and whites/blacks to use the available range without clipping.
 */
export function autoTone(img: RgbaImage): Partial<PhotoEdit["basic"]> {
  const mean = meanLinearLuminance(img, 2);
  const exposure = mean > 0 ? Math.max(-2, Math.min(2, Math.log2(0.18 / mean) * 0.7)) : 0;
  const h = computeHistogram(img, 2);
  const pct = (p: number) => {
    let acc = 0;
    const target = h.samples * p;
    for (let i = 0; i < 256; i++) {
      acc += h.luma[i]!;
      if (acc >= target) return i;
    }
    return 255;
  };
  const lo = pct(0.005), hi = pct(0.995);
  const blacks = Math.max(-60, Math.min(30, -((lo - 4) / 40) * 40));
  const whites = Math.max(-30, Math.min(60, ((250 - hi) / 40) * 40));
  return { exposure: Math.round(exposure * 100) / 100, blacks: Math.round(blacks), whites: Math.round(whites) };
}
