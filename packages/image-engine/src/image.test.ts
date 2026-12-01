import { describe, expect, it } from "vitest";
import { srgbToLinear } from "@forma/color-engine";
import {
  BUILT_IN_PRESETS, autoTone, buildToneLut, defaultPhotoEdit, downscale, maxCropForStraighten, normalizePhotoEdit,
  outputSize, patchPhotoEdit, renderGeometry, renderPhoto, type RgbaImage,
} from "./index";

function make(w: number, h: number, f: (x: number, y: number) => [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      const i = (y * w + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}
const at = (img: RgbaImage, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const gradient = make(64, 48, (x, y) => [x * 4, y * 5, 128]);

describe("non-destructive render", () => {
  it("default edit reproduces the source within 1 code value", () => {
    const out = renderPhoto(gradient, defaultPhotoEdit());
    expect(out.width).toBe(64);
    let maxErr = 0;
    for (let i = 0; i < out.data.length; i++) maxErr = Math.max(maxErr, Math.abs(out.data[i]! - gradient.data[i]!));
    expect(maxErr).toBeLessThanOrEqual(1);
  });
  it("never mutates the source", () => {
    const copy = new Uint8ClampedArray(gradient.data);
    renderPhoto(gradient, patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 2, contrast: 50 } }));
    expect(gradient.data).toEqual(copy);
  });
});

describe("exposure & white balance", () => {
  it("+1 EV doubles linear light (below the roll-off knee)", () => {
    const src = make(1, 1, () => [60, 60, 60]);
    const out = renderPhoto(src, patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 1 } }));
    const lin = srgbToLinear(out.data[0]! / 255);
    expect(lin / srgbToLinear(60 / 255)).toBeCloseTo(2, 1);
  });
  it("exposure pushes roll off smoothly instead of hard clipping", () => {
    const src = make(2, 1, (x) => (x === 0 ? [200, 200, 200] : [230, 230, 230]));
    const out = renderPhoto(src, patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 2 } }));
    expect(out.data[0]).toBeLessThan(out.data[4]!); // tonal separation survives
  });
  it("positive temperature warms a neutral grey", () => {
    const out = renderPhoto(make(1, 1, () => [128, 128, 128]), patchPhotoEdit(defaultPhotoEdit(), { basic: { temperature: 50 } }));
    expect(out.data[0]!).toBeGreaterThan(out.data[2]! + 20);
  });
});

describe("tone & colour", () => {
  it("tone LUT is monotone for extreme settings", () => {
    for (const s of [-100, 100]) {
      const lut = buildToneLut({ ...defaultPhotoEdit().basic, contrast: s, highlights: -s, shadows: s, whites: s, blacks: -s });
      for (let i = 1; i < lut.length; i++) expect(lut[i]!).toBeGreaterThanOrEqual(lut[i - 1]! - 1e-6);
    }
  });
  it("shadows lifts dark tones more than bright ones", () => {
    const src = make(2, 1, (x) => (x === 0 ? [40, 40, 40] : [220, 220, 220]));
    const out = renderPhoto(src, patchPhotoEdit(defaultPhotoEdit(), { basic: { shadows: 80 } }));
    expect(out.data[0]! - 40).toBeGreaterThan(out.data[4]! - 220 + 5);
  });
  it("saturation −100 yields neutral pixels", () => {
    const out = renderPhoto(make(1, 1, () => [200, 50, 30]), patchPhotoEdit(defaultPhotoEdit(), { basic: { saturation: -100 } }));
    const [r, g, b] = at(out, 0, 0);
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThanOrEqual(1);
  });
  it("HSL red saturation affects reds but not blues", () => {
    const src = make(2, 1, (x) => (x === 0 ? [200, 40, 40] : [40, 40, 200]));
    const out = renderPhoto(src, patchPhotoEdit(defaultPhotoEdit(), { hsl: { red: { hue: 0, saturation: -100, luminance: 0 } } }));
    const [r0, g0] = at(out, 0, 0);
    const [, , b1] = at(out, 1, 0);
    expect(Math.abs(r0! - g0!)).toBeLessThan(10);
    expect(b1).toBeGreaterThan(190);
  });
  it("every built-in preset renders finite in-range output", () => {
    for (const p of BUILT_IN_PRESETS) {
      const out = renderPhoto(gradient, patchPhotoEdit(defaultPhotoEdit(), p.patch));
      expect(out.data.length).toBe(gradient.data.length);
    }
  });
});

describe("geometry", () => {
  const quad = make(4, 2, (x) => (x < 2 ? [255, 0, 0] : [0, 0, 255])); // left red, right blue
  const geo = (g: Partial<ReturnType<typeof defaultPhotoEdit>["geometry"]>) => ({ ...defaultPhotoEdit().geometry, ...g });

  it("rotates 90° clockwise", () => {
    const out = renderGeometry(quad, geo({ orientation: 90 }));
    expect([out.width, out.height]).toEqual([2, 4]);
    expect(at(out, 0, 0).slice(0, 3)).toEqual([255, 0, 0]); // left edge → top
    expect(at(out, 0, 3).slice(0, 3)).toEqual([0, 0, 255]);
  });
  it("rotates 270° and 180°", () => {
    const r270 = renderGeometry(quad, geo({ orientation: 270 }));
    expect(at(r270, 0, 0).slice(0, 3)).toEqual([0, 0, 255]);
    const r180 = renderGeometry(quad, geo({ orientation: 180 }));
    expect(at(r180, 0, 0).slice(0, 3)).toEqual([0, 0, 255]);
  });
  it("flips horizontally", () => {
    const out = renderGeometry(quad, geo({ flipH: true }));
    expect(at(out, 0, 0).slice(0, 3)).toEqual([0, 0, 255]);
  });
  it("crops to the requested region", () => {
    const out = renderGeometry(quad, geo({ crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }));
    expect([out.width, out.height]).toEqual([2, 2]);
    expect(at(out, 0, 0).slice(0, 3)).toEqual([0, 0, 255]);
    expect(outputSize(4000, 3000, geo({ crop: { x: 0, y: 0, w: 0.5, h: 0.5 }, orientation: 90 }))).toEqual({ width: 1500, height: 2000 });
  });
  it("auto-crop for straighten leaves no empty corners", () => {
    const img = make(200, 120, () => [100, 150, 200]);
    const crop = maxCropForStraighten(200, 120, 12);
    const out = renderGeometry(img, geo({ straighten: 12, crop }));
    let transparent = 0;
    for (let i = 3; i < out.data.length; i += 4) if (out.data[i]! < 250) transparent++;
    expect(transparent).toBe(0);
    expect(out.width / out.height).toBeCloseTo(200 / 120, 1);
  });
  it("scaled preview renders at the requested size", () => {
    const out = renderPhoto(gradient, defaultPhotoEdit(), { scale: 0.5 });
    expect([out.width, out.height]).toEqual([32, 24]);
  });
});

describe("detail", () => {
  it("sharpening increases edge contrast", () => {
    const edge = make(20, 20, (x) => (x < 10 ? [80, 80, 80] : [170, 170, 170]));
    const out = renderPhoto(edge, patchPhotoEdit(defaultPhotoEdit(), { detail: { sharpenAmount: 120, sharpenRadius: 1.5 } }));
    expect(at(out, 9, 10)[0]!).toBeLessThan(80);
    expect(at(out, 10, 10)[0]!).toBeGreaterThan(170);
  });
  it("noise reduction lowers variance in a flat noisy region", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const noisy = make(40, 40, () => { const v = 120 + (rnd() - 0.5) * 30; return [v, v, v]; });
    const variance = (img: RgbaImage) => {
      let s = 0, s2 = 0, n = 0;
      for (let i = 0; i < img.data.length; i += 4) { s += img.data[i]!; s2 += img.data[i]! ** 2; n++; }
      return s2 / n - (s / n) ** 2;
    };
    const out = renderPhoto(noisy, patchPhotoEdit(defaultPhotoEdit(), { detail: { denoise: 80 } }));
    expect(variance(out)).toBeLessThan(variance(noisy) * 0.6);
  });
});

describe("edit data", () => {
  it("normalize clamps hostile input", () => {
    const e = normalizePhotoEdit({ basic: { exposure: 999, contrast: Number.NaN }, geometry: { orientation: 45, crop: { x: -1, y: 0, w: 5, h: 1 } } } as never);
    expect(e.basic.exposure).toBe(5);
    expect(e.basic.contrast).toBe(0);
    expect(e.geometry.orientation).toBe(0);
    expect(e.geometry.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("downscale bounds the longest edge", () => {
    const d = downscale(make(400, 100, () => [10, 20, 30]), 100);
    expect([d.width, d.height]).toEqual([100, 25]);
    expect(at(d, 50, 10).slice(0, 3)).toEqual([10, 20, 30]);
  });
  it("auto tone brightens a dark image and darkens a bright one", () => {
    expect(autoTone(make(32, 32, () => [30, 30, 30])).exposure!).toBeGreaterThan(0.5);
    expect(autoTone(make(32, 32, () => [230, 230, 230])).exposure!).toBeLessThan(-0.5);
  });
});
