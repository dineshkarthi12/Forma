import { describe, expect, it } from "vitest";
import {
  applyOverlays, CoverageRaster, createShapeOverlay, createTextOverlay, defaultPhotoEdit, downscale, ellipsePoly, layoutText, normalizeOverlays, overlayBounds,
  overlayFont, patchPhotoEdit, rectPoly, renderOverlays, renderPhoto, renderPhoto16, widen16, type OverlayItem, type RgbaImage,
} from "./index";

const area = (cov: Float32Array) => cov.reduce((a, b) => a + b, 0);
const black = (w: number, h: number): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255;
  return { width: w, height: h, data };
};
const lum = (img: RgbaImage, x: number, y: number) => img.data[(y * img.width + x) * 4]!;
const withOverlays = (overlays: OverlayItem[], extra: Parameters<typeof patchPhotoEdit>[1] = {}) => patchPhotoEdit(defaultPhotoEdit(), { overlays, ...extra });
/** Bounding box of pixels brighter than `t`. */
const ink = (img: RgbaImage, t = 128) => {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (lum(img, x, y) > t) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
};

describe("coverage rasterizer", () => {
  it("computes exact areas, including partial pixels", () => {
    const r = new CoverageRaster(40, 30);
    r.polygon([[5.25, 3.5], [15.75, 3.5], [15.75, 10.75], [5.25, 10.75]]);
    const cov = r.coverage();
    expect(area(cov)).toBeCloseTo(10.5 * 7.25, 4);
    expect(cov[3 * 40 + 5]).toBeCloseTo(0.75 * 0.5, 5); // corner pixel
    expect(cov[5 * 40 + 8]).toBeCloseTo(1, 6);
  });
  it("approximates a circle and cancels opposite-winding holes", () => {
    const r = new CoverageRaster(100, 100);
    r.polygon(ellipsePoly(50, 50, 30, 30));
    r.polygon(ellipsePoly(50, 50, 15, 15, 0, true));
    const cov = r.coverage();
    expect(area(cov) / (Math.PI * (30 * 30 - 15 * 15))).toBeCloseTo(1, 2);
    expect(cov[50 * 100 + 50]).toBeLessThan(1e-6); // hole
    expect(cov[50 * 100 + 72]).toBeCloseTo(1, 5); // ring
  });
  it("clips shapes that extend past every edge", () => {
    const r = new CoverageRaster(10, 10);
    r.polygon([[-5, -5], [15, -5], [15, 15], [-5, 15]]);
    expect(area(r.coverage())).toBeCloseTo(100, 4);
  });
  it("rounded rectangles lose exactly the corner areas", () => {
    const r = new CoverageRaster(80, 60);
    r.polygon(rectPoly(40, 30, 60, 40, 10));
    expect(area(r.coverage()) / (60 * 40 - (4 - Math.PI) * 100)).toBeCloseTo(1, 2);
  });
});

describe("embedded TrueType fonts", () => {
  it("parses metrics, cmap, composite glyphs and kerning", () => {
    const f = overlayFont("inter");
    expect(f.unitsPerEm).toBeGreaterThan(500);
    const A = f.glyphIndex(65), V = f.glyphIndex(86);
    expect(A).toBeGreaterThan(0);
    expect(f.advance(f.glyphIndex(105))).toBeLessThan(f.advance(f.glyphIndex(87))); // i narrower than W
    expect(f.contours(f.glyphIndex(0xe9)).length).toBeGreaterThan(f.contours(f.glyphIndex(101)).length); // é = e + accent (composite)
    expect(f.kerning(65, 86)).toBeLessThan(0); // "AV" kerns tighter
    expect(f.glyphIndex(0x4e2d)).toBe(0); // no CJK in the Latin subset
    for (const k of ["inter-bold", "playfair", "mono"] as const) expect(overlayFont(k).glyphIndex(97)).toBeGreaterThan(0);
  });
  it("lays out with kerning, letter spacing and alignment", () => {
    const t = { ...createTextOverlay("AV"), font: "inter" as const, size: 0.1 };
    const f = overlayFont("inter"), S = 1000, scale = (0.1 * S) / f.unitsPerEm;
    const l = layoutText(t, S);
    expect(l.width).toBeCloseTo((f.advance(f.glyphIndex(65)) + f.advance(f.glyphIndex(86)) + f.kerning(65, 86)) * scale, 6);
    expect(layoutText({ ...t, letterSpacing: 0.1 }, S).width).toBeCloseTo(l.width + 0.1 * 0.1 * S, 6);
    expect(layoutText({ ...t, align: "left" }, S).left).toBe(0);
    expect(layoutText({ ...t, align: "right" }, S).left).toBeCloseTo(-l.width, 6);
    const two = layoutText({ ...t, text: "AV\nAV" }, S);
    expect(two.height - l.height).toBeCloseTo(1.2 * 0.1 * S, 6);
  });
});

describe("text overlays", () => {
  const plain = (p: Partial<ReturnType<typeof createTextOverlay>>) => ({ ...createTextOverlay(), shadow: { ...createTextOverlay().shadow, enabled: false }, ...p });
  it("renders glyph outlines with holes, centred on the anchor", () => {
    const out = renderPhoto(black(300, 200), withOverlays([plain({ text: "O", size: 0.6, font: "inter" })]));
    const b = ink(out);
    expect(Math.abs((b.x0 + b.x1) / 2 - 150)).toBeLessThan(3);
    expect(Math.abs((b.y0 + b.y1) / 2 - 100)).toBeLessThan(12); // box centred vertically
    expect(lum(out, 150, Math.round((b.y0 + b.y1) / 2))).toBeLessThan(30); // the counter of "O" is a hole
    expect(lum(out, b.x0 + 3, Math.round((b.y0 + b.y1) / 2))).toBeGreaterThan(200);
  });
  it("aligns left and right edges to the anchor", () => {
    const left = ink(renderPhoto(black(400, 200), withOverlays([plain({ text: "Hello", size: 0.2, align: "left", x: 0.1 })])));
    expect(Math.abs(left.x0 - 40)).toBeLessThan(8);
    const right = ink(renderPhoto(black(400, 200), withOverlays([plain({ text: "Hello", size: 0.2, align: "right", x: 0.9 })])));
    expect(Math.abs(right.x1 - 360)).toBeLessThan(8);
  });
  it("draws a soft offset shadow under the text", () => {
    const img = { ...black(300, 200) };
    img.data.fill(128); for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    const t = { ...createTextOverlay("I"), font: "inter-bold" as const, size: 0.5, shadow: { enabled: true, color: "#000000", opacity: 1, blur: 0.01, dx: 0.06, dy: 0 } };
    const out = renderPhoto(img, withOverlays([t]));
    const b = ink(out, 240);
    expect(lum(out, b.x1 + 6, 100)).toBeLessThan(80); // shadow to the right of the stem
    expect(lum(out, b.x0 - 6, 100)).toBeGreaterThan(115); // nothing to the left
  });
  it("is independent of crop and resolution (output-frame coordinates)", () => {
    const t = plain({ text: "FORMA", size: 0.15 });
    const big = black(800, 600), small = downscale(big, 400);
    const a = downscale(renderPhoto(big, withOverlays([t])), 400), b = renderPhoto(small, withOverlays([t]));
    let diff = 0;
    for (let i = 0; i < a.data.length; i += 4) diff += Math.abs(a.data[i]! - b.data[i]!);
    expect(diff / (a.data.length / 4)).toBeLessThan(4);
    const cropped = renderPhoto(big, withOverlays([t], { geometry: { crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } } }));
    const c = ink(cropped);
    expect(Math.abs((c.x0 + c.x1) / 2 - 200)).toBeLessThan(4); // still centred in the cropped frame
  });
  it("applies in 16-bit renders", () => {
    const out = renderPhoto16(widen16(black(200, 100)), withOverlays([plain({ text: "I", size: 0.8 })]));
    expect(out.data[(50 * 200 + 100) * 4]).toBeGreaterThan(60000);
  });
});

describe("shape overlays", () => {
  it("fills, strokes and respects opacity and rotation", () => {
    const rect = { ...createShapeOverlay("rect"), fill: "#FF0000", w: 0.5, h: 0.2 }; // 100×40 on a 200 short edge
    const out = renderPhoto(black(300, 200), withOverlays([rect]));
    expect(Array.from(out.data.subarray((100 * 300 + 150) * 4, (100 * 300 + 150) * 4 + 3))).toEqual([255, 0, 0]);
    expect(lum(out, 150, 125)).toBe(0); // outside (h = 40 → 80…120)
    const rot = renderPhoto(black(300, 200), withOverlays([{ ...rect, rotation: 90 }]));
    expect(lum(rot, 150, 140)).toBe(255); // now tall
    expect(lum(rot, 190, 100)).toBe(0);
    const half = renderPhoto(black(300, 200), withOverlays([{ ...rect, opacity: 0.5 }]));
    expect(Math.abs(lum(half, 150, 100) - 128)).toBeLessThanOrEqual(1);
    const ring = renderPhoto(black(300, 200), withOverlays([{ ...createShapeOverlay("ellipse"), fill: null, stroke: "#FFFFFF", strokeWidth: 0.04, w: 0.6, h: 0.6 }]));
    expect(lum(ring, 150, 100)).toBe(0); // hollow
    expect(lum(ring, 150 + 60, 100)).toBe(255); // on the stroke (radius 60)
  });
  it("draws lines and arrowheads", () => {
    const arrow = { ...createShapeOverlay("arrow"), x: 0.1, y: 0.5, x2: 0.9, y2: 0.5, stroke: "#FFFFFF", strokeWidth: 0.02 };
    const out = renderPhoto(black(400, 200), withOverlays([arrow]));
    expect(lum(out, 100, 100)).toBe(255); // shaft
    expect(lum(out, 100, 110)).toBe(0); // shaft is ~4 px thick
    expect(lum(out, 346, 104)).toBe(255); // head is wider than the shaft (head spans 344–360, half-width ≈ 9.6 px at its base)
    const b = overlayBounds(arrow, 400, 200);
    expect([Math.round(b.cx), Math.round(b.cy), Math.round(b.w), Math.round(b.rotation)]).toEqual([200, 100, 320, 0]);
  });
});

describe("overlay compositing helpers and validation", () => {
  it("renderOverlays over the base equals applyOverlays", () => {
    const items: OverlayItem[] = [{ ...createShapeOverlay("rect"), opacity: 0.6 }, createTextOverlay("Hi")];
    const rgba = renderOverlays(items, 200, 120);
    const rgb = new Float32Array(200 * 120 * 3).fill(0.5);
    applyOverlays(rgb, 200, 120, items);
    let maxd = 0;
    for (let i = 0; i < 200 * 120; i++) {
      const a = rgba[i * 4 + 3]! / 255;
      for (let c = 0; c < 3; c++) maxd = Math.max(maxd, Math.abs((rgba[i * 4 + c]! / 255) * a + 0.5 * (1 - a) - rgb[i * 3 + c]!));
    }
    expect(maxd).toBeLessThan(0.02);
    expect(rgba[3]).toBe(0); // transparent elsewhere
  });
  it("clamps untrusted overlays", () => {
    const o = normalizeOverlays([{ type: "text", text: "x".repeat(900), font: "comic", size: 9, color: "red" }, { type: "evil" }, { type: "line", fill: "#123456", stroke: null }, ...Array.from({ length: 80 }, () => ({ type: "rect" }))]);
    expect(o).toHaveLength(50);
    expect(o[0]).toMatchObject({ type: "text", font: "inter", size: 1, color: "#FFFFFF" });
    expect((o[0] as { text: string }).text).toHaveLength(500);
    expect(o[1]).toMatchObject({ type: "line", stroke: null, fill: "#123456" });
    expect(defaultPhotoEdit().overlays).toEqual([]);
  });
});
