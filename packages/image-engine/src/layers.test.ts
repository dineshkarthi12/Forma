import { linearToSrgb } from "@forma/color-engine";
import { describe, expect, it } from "vitest";
import {
  blendPixel, createLayer, defaultPhotoEdit, downscale, layerMask, normalizeLayers, outputToSource, patchPhotoEdit, renderGeometry, renderPhoto,
  renderPhoto16, sourceToOutput, widen16, maskPointCount, MAX_MASK_POINTS, type PhotoEdit, type PhotoLayer, type RgbaImage,
} from "./index";

const grey = (w: number, h: number, v = 118): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([v, v, v, 255], i * 4);
  return { width: w, height: h, data };
};
const px = (img: RgbaImage, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
const withLayers = (layers: PhotoLayer[], geometry?: Partial<PhotoEdit["geometry"]>) =>
  patchPhotoEdit(defaultPhotoEdit(), { layers, ...(geometry ? { geometry } : {}) });
const exposureLayer = (maskKind: "full" | "linear" | "radial" | "brush", ev = 1) => {
  const l = createLayer("adjust", maskKind);
  l.adjust.exposure = ev;
  return l;
};

describe("layer coordinates", () => {
  const geoms: Array<PhotoEdit["geometry"]> = [
    { crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0, orientation: 0, flipH: false, flipV: false },
    { crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 }, straighten: 7, orientation: 90, flipH: true, flipV: false },
    { crop: { x: 0.05, y: 0, w: 0.9, h: 0.8 }, straighten: -12, orientation: 270, flipH: false, flipV: true },
    { crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.7 }, straighten: 3, orientation: 180, flipH: true, flipV: true },
  ];
  it("sourceToOutput inverts outputToSource", () => {
    for (const g of geoms)
      for (const [x, y] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.7]] as const) {
        const [u, v] = outputToSource(g, 400, 300, x, y);
        const [x2, y2] = sourceToOutput(g, 400, 300, u, v);
        expect(x2).toBeCloseTo(x, 9);
        expect(y2).toBeCloseTo(y, 9);
      }
  });
  it("matches where renderGeometry samples the source", () => {
    // Source encodes its own coordinates: R = x, G = y.
    const W = 200, H = 150;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([x, y, 0, 255], (y * W + x) * 4);
    for (const g of geoms.map((g) => ({ ...g, straighten: 0 }))) {
      const out = renderGeometry({ width: W, height: H, data }, g);
      for (const [ox, oy] of [[3, 4], [20, 30], [out.width - 5, out.height - 6]] as const) {
        const [u, v] = outputToSource(g, W, H, (ox + 0.5) / out.width, (oy + 0.5) / out.height);
        const [r, gg] = px(out, ox, oy);
        expect(Math.abs(r! - (u * W - 0.5)), JSON.stringify(g)).toBeLessThanOrEqual(1);
        expect(Math.abs(gg! - (v * H - 0.5)), JSON.stringify(g)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("masked adjustment layers", () => {
  const src = grey(200, 100); // sRGB 118 ≈ linear 0.18
  const plus1 = Math.round(linearToSrgb(Math.min(1, (118 / 255 <= 0.04045 ? 118 / 255 / 12.92 : ((118 / 255 + 0.055) / 1.055) ** 2.4) * 2)) * 255);

  it("a full-image layer applies exposure in linear light", () => {
    const out = renderPhoto(src, withLayers([exposureLayer("full")]));
    expect(Math.abs(px(out, 100, 50)[0]! - plus1)).toBeLessThanOrEqual(1);
  });

  it("a linear gradient fades from its start to its end and follows the content through a flip", () => {
    const l = exposureLayer("linear");
    l.mask.linear = { x0: 0.5, y0: 0, x1: 0.5, y1: 1 }; // fully on at the top of the source
    const out = renderPhoto(src, withLayers([l]));
    expect(px(out, 100, 1)[0]).toBeGreaterThan(plus1 - 3);
    expect(px(out, 100, 98)[0]).toBeLessThan(121);
    expect(px(out, 100, 50)[0]).toBeGreaterThan(121);
    const flipped = renderPhoto(src, withLayers([l], { flipV: true }));
    expect(px(flipped, 100, 98)[0]).toBeGreaterThan(plus1 - 3); // source top is now at the bottom
    expect(px(flipped, 100, 1)[0]).toBeLessThan(121);
  });

  it("a radial mask affects the inside (or the outside when inverted)", () => {
    const l = exposureLayer("radial");
    l.mask.radial = { cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.3, angle: 0, feather: 0.2 };
    const out = renderPhoto(src, withLayers([l]));
    expect(Math.abs(px(out, 100, 50)[0]! - plus1)).toBeLessThanOrEqual(1);
    expect(px(out, 2, 2)[0]).toBe(118);
    l.mask.invert = true;
    const inv = renderPhoto(src, withLayers([l]));
    expect(px(inv, 100, 50)[0]).toBe(118);
    expect(Math.abs(px(inv, 2, 2)[0]! - plus1)).toBeLessThanOrEqual(1);
  });

  it("brush strokes add and erase in order, with hard or soft edges", () => {
    const l = exposureLayer("brush");
    // Horizontal hard stroke across the middle (radius 0.1 short-edge = 10 px), then erase its right half.
    l.mask.strokes = [
      { erase: false, size: 0.1, feather: 0, flow: 1, points: [0.1, 0.5, 0.9, 0.5] },
      { erase: true, size: 0.3, feather: 0, flow: 1, points: [0.75, 0.5, 0.95, 0.5] },
    ];
    const out = renderPhoto(src, withLayers([l]));
    expect(Math.abs(px(out, 60, 50)[0]! - plus1)).toBeLessThanOrEqual(2); // painted
    expect(Math.abs(px(out, 60, 57)[0]! - plus1)).toBeLessThanOrEqual(2); // inside radius
    expect(px(out, 60, 65)[0]).toBe(118); // outside radius
    expect(px(out, 170, 50)[0]).toBe(118); // erased
    // A half-flow stroke applies half the effect.
    l.mask.strokes = [{ erase: false, size: 0.1, feather: 0, flow: 0.5, points: [0.1, 0.5, 0.9, 0.5] }];
    const half = px(renderPhoto(src, withLayers([l])), 60, 50)[0]!;
    expect(Math.abs(half - (118 + plus1) / 2)).toBeLessThanOrEqual(2);
  });

  it("a luminance range limits the layer to matching tones", () => {
    const img = grey(100, 20, 30);
    for (let y = 0; y < 20; y++) for (let x = 50; x < 100; x++) img.data.set([220, 220, 220, 255], (y * 100 + x) * 4);
    const l = createLayer("adjust", "full");
    l.adjust.exposure = -1;
    l.mask.range = { enabled: true, min: 0.6, max: 1, feather: 0.05 };
    const out = renderPhoto(img, withLayers([l]));
    expect(px(out, 10, 10)[0]).toBe(30); // shadows untouched
    expect(px(out, 80, 10)[0]).toBeLessThan(180); // highlights darkened
  });

  it("masks agree between a preview proxy and full resolution", () => {
    const big = grey(800, 400);
    const l = exposureLayer("brush");
    l.mask.strokes = [{ erase: false, size: 0.08, feather: 0.6, flow: 1, points: [0.2, 0.3, 0.5, 0.7, 0.8, 0.4] }];
    l.mask.kind = "brush";
    const r = exposureLayer("radial", -1);
    const edit = withLayers([l, r]);
    const full = downscale(renderPhoto(big, edit), 200);
    const prox = renderPhoto(downscale(big, 200), edit);
    let maxd = 0;
    for (let i = 0; i < full.data.length; i += 4) maxd = Math.max(maxd, Math.abs(full.data[i]! - prox.data[i]!));
    expect(maxd).toBeLessThanOrEqual(6);
  });

  it("applies in 16-bit renders too", () => {
    const out = renderPhoto16(widen16(src), withLayers([exposureLayer("full")]));
    expect(Math.abs(out.data[(50 * 200 + 100) * 4]! / 257 - plus1)).toBeLessThan(1);
  });

  it("hidden or transparent layers change nothing", () => {
    const l = exposureLayer("full");
    l.visible = false;
    expect(px(renderPhoto(src, withLayers([l])), 5, 5)[0]).toBe(118);
    const m = layerMask(l.mask, defaultPhotoEdit().geometry, 10, 10, 4, 4, null);
    expect(Array.from(m).every((v) => v === 1)).toBe(true);
  });
});

describe("fill layers and blend modes", () => {
  const o = new Float32Array(3);
  const blend = (mode: Parameters<typeof blendPixel>[0], b: number[], l: number[]) => (blendPixel(mode, b[0]!, b[1]!, b[2]!, l[0]!, l[1]!, l[2]!, o), Array.from(o));
  it("matches the W3C compositing formulas", () => {
    expect(blend("multiply", [0.5, 0.5, 0.5], [0.5, 1, 0])).toEqual([0.25, 0.5, 0]);
    expect(blend("screen", [0.5, 0.5, 0.5], [0.5, 1, 0])).toEqual([0.75, 1, 0.5]);
    expect(blend("overlay", [0.25, 0.75, 0.5], [0.5, 0.5, 1])).toEqual([0.25, 0.75, 1]);
    const sl = blend("softLight", [0.5, 0.5, 0.5], [0, 0.5, 1]);
    expect(sl[0]).toBeCloseTo(0.25, 6); expect(sl[1]).toBeCloseTo(0.5, 6); expect(sl[2]).toBeCloseTo(Math.SQRT1_2, 6);
    const Y = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const col = blend("color", [0.4, 0.4, 0.4], [0.9, 0.2, 0.1]);
    expect(Y(col)).toBeCloseTo(0.4, 5); // keeps base luminance, takes the layer's hue
    expect(col[0]!).toBeGreaterThan(col[1]!);
    const lum = blend("luminosity", [0.9, 0.2, 0.1], [0.6, 0.6, 0.6]);
    expect(Y(lum)).toBeCloseTo(0.6, 5);
  });
  it("a 50% normal fill mixes halfway", () => {
    const l = createLayer("fill", "full");
    l.blend = "normal"; l.opacity = 0.5; l.color = "#FF0000";
    const out = renderPhoto(grey(10, 10, 100), withLayers([l]));
    const [r, g, b] = px(out, 5, 5);
    expect(Math.abs(r! - 177.5)).toBeLessThanOrEqual(1);
    expect([g, b]).toEqual([50, 50]);
  });
});

describe("layer validation", () => {
  it("clamps untrusted values, drops garbage and caps counts", () => {
    const raw = [
      { kind: "adjust", opacity: 9, blend: "evil", adjust: { exposure: 99 }, mask: { kind: "radial", radial: { rx: -1 }, strokes: [{ points: [0.1, 0.1, "x", 0.5, 0.2] }, { points: "nope" }] } },
      null, "junk",
      ...Array.from({ length: 30 }, () => ({ kind: "fill", color: "red" })),
    ];
    const l = normalizeLayers(raw);
    expect(l.length).toBe(16);
    expect(l[0]).toMatchObject({ opacity: 1, blend: "normal", adjust: { exposure: 4 }, mask: { kind: "radial", radial: { rx: 0.005 } } });
    expect(l[0]!.mask.strokes).toHaveLength(1);
    expect(l[0]!.mask.strokes[0]!.points).toEqual([0.1, 0.1, 0, 0.5]);
    expect(l[1]!.color).toBe("#20BFA5");
    expect(normalizeLayers("nope")).toEqual([]);
    // Brush point budget per mask.
    const many = Array.from({ length: 30 }, () => ({ points: Array.from({ length: 2000 }, (_, i) => (i % 100) / 100) }));
    const capped = normalizeLayers([{ mask: { kind: "brush", strokes: many } }])[0]!;
    expect(maskPointCount(capped.mask)).toBe(MAX_MASK_POINTS);
    expect(defaultPhotoEdit().layers).toEqual([]);
  });
});
