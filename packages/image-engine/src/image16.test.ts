import { describe, expect, it } from "vitest";
import { defaultPhotoEdit, patchPhotoEdit, renderPhoto, renderPhoto16, widen16, type RgbaImage16 } from "./index";

function ramp16(w: number, h: number): RgbaImage16 {
  const data = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((x / (w - 1)) * 65535);
      data[i] = v;
      data[i + 1] = Math.round(v * 0.8);
      data[i + 2] = Math.round(v * 0.6);
      data[i + 3] = 65535;
    }
  return { width: w, height: h, data };
}

describe("16-bit pipeline", () => {
  it("identity edit round-trips 16-bit data within a few code values", () => {
    const src = ramp16(4096, 2);
    const out = renderPhoto16(src, defaultPhotoEdit(), { skipDetail: true });
    let max = 0;
    for (let i = 0; i < src.data.length; i++) if (i % 4 !== 3) max = Math.max(max, Math.abs(out.data[i]! - src.data[i]!));
    expect(max).toBeLessThanOrEqual(24); // < 0.04% of full scale; 8-bit quantisation alone is 128
  });

  it("keeps thousands of distinct levels through an edit (no 8-bit banding)", () => {
    const src = ramp16(8192, 1);
    const edit = patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 0.4, contrast: 25, shadows: 20 } });
    const out = renderPhoto16(src, edit, { skipDetail: true });
    const levels = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) levels.add(out.data[i]!);
    expect(levels.size).toBeGreaterThan(5000);
    // the same edit through the 8-bit path can only produce ≤ 256 levels
    const eight = renderPhoto({ width: 8192, height: 1, data: new Uint8ClampedArray(Array.from(src.data, (v) => v >> 8)) }, edit, { skipDetail: true });
    expect(new Set(Array.from(eight.data).filter((_, i) => i % 4 === 0)).size).toBeLessThanOrEqual(256);
  });

  it("agrees with the 8-bit path and supports geometry", () => {
    const src8 = { width: 64, height: 32, data: new Uint8ClampedArray(64 * 32 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256)) };
    const edit = patchPhotoEdit(defaultPhotoEdit(), { basic: { temperature: 20, saturation: -30 }, geometry: { orientation: 90, flipH: true } });
    const a = renderPhoto(src8, edit, { skipDetail: true });
    const b = renderPhoto16(widen16(src8), edit, { skipDetail: true });
    expect([b.width, b.height]).toEqual([a.width, a.height]);
    let max = 0;
    for (let i = 0; i < a.data.length; i++) max = Math.max(max, Math.abs(a.data[i]! - b.data[i]! / 257));
    expect(max).toBeLessThanOrEqual(1);
  });
});
