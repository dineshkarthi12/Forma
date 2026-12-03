import { describe, expect, it } from "vitest";
import { createImageLayer, defaultPhotoEdit, downscale, imageLayerCorners, normalizeLayers, patchPhotoEdit, renderPhoto, type PhotoLayer, type RgbaImage } from "./index";

const solid = (w: number, h: number, rgba: [number, number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};
const px = (img: RgbaImage, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));
const edit = (layers: PhotoLayer[], geometry?: object) => patchPhotoEdit(defaultPhotoEdit(), { layers, ...(geometry ? { geometry } : {}) });
const base = solid(200, 100, [118, 118, 118, 255]);

describe("image layers", () => {
  const red = solid(10, 10, [255, 0, 0, 255]);
  it("places a picture by centre and width (short-edge units)", () => {
    const l = createImageLayer("red", "Red");
    l.image!.width = 0.2; // 20 px on a 100 px short edge
    const out = renderPhoto(base, edit([l]), { layerImages: { red } });
    expect(px(out, 100, 50)).toEqual([255, 0, 0]);
    expect(px(out, 108, 42)).toEqual([255, 0, 0]);
    expect(px(out, 112, 50)).toEqual([118, 118, 118]);
    expect(px(out, 100, 62)).toEqual([118, 118, 118]);
  });

  it("rotates a non-square picture and respects its alpha", () => {
    const wide = solid(40, 10, [0, 0, 255, 255]); // 4:1
    for (let y = 0; y < 10; y++) for (let x = 20; x < 40; x++) wide.data[(y * 40 + x) * 4 + 3] = 0; // right half transparent
    const l = createImageLayer("wide", "Wide");
    l.image!.width = 0.6; // 60 × 15 px
    const flat = renderPhoto(base, edit([l]), { layerImages: { wide } });
    expect(px(flat, 85, 50)).toEqual([0, 0, 255]); // left half shows
    expect(px(flat, 115, 50)).toEqual([118, 118, 118]); // transparent right half
    l.image!.rotation = 90;
    const rot = renderPhoto(base, edit([l]), { layerImages: { wide } });
    expect(px(rot, 100, 35)).toEqual([0, 0, 255]); // now vertical: left half → top
    expect(px(rot, 85, 50)).toEqual([118, 118, 118]);
  });

  it("stays attached to the photo through a flip, and blends and masks like any layer", () => {
    const l = createImageLayer("red", "Red");
    Object.assign(l.image!, { x: 0.25, width: 0.2 });
    const flipped = renderPhoto(base, edit([l], { flipH: true }), { layerImages: { red } });
    expect(px(flipped, 150, 50)).toEqual([255, 0, 0]);
    expect(px(flipped, 50, 50)).toEqual([118, 118, 118]);
    const mult = renderPhoto(base, edit([{ ...l, blend: "multiply" }]), { layerImages: { red } });
    expect(px(mult, 50, 50)).toEqual([118, 0, 0]);
    const erased = { ...l, mask: { ...l.mask, strokes: [{ erase: true, size: 0.3, feather: 0, flow: 1, points: [0.25, 0.5, 0.25, 0.5] }] } };
    expect(px(renderPhoto(base, edit([erased]), { layerImages: { red } }), 50, 50)).toEqual([118, 118, 118]);
  });

  it("skips layers whose picture isn't available, and agrees between proxy and full resolution", () => {
    const l = createImageLayer("missing", "Missing");
    expect(px(renderPhoto(base, edit([l])), 100, 50)).toEqual([118, 118, 118]);
    const pic = solid(64, 64, [20, 200, 120, 255]);
    for (let i = 0; i < 64 * 64; i++) pic.data[i * 4] = (i * 37) % 255; // some texture
    const p = createImageLayer("pic", "Pic");
    p.image!.rotation = 30;
    const big = solid(800, 400, [118, 118, 118, 255]);
    const a = downscale(renderPhoto(big, edit([p]), { layerImages: { pic } }), 200);
    const b = renderPhoto(downscale(big, 200), edit([p]), { layerImages: { pic } });
    let diff = 0;
    for (let i = 0; i < a.data.length; i += 4) diff += Math.abs(a.data[i + 1]! - b.data[i + 1]!);
    expect(diff / (a.data.length / 4)).toBeLessThan(3);
  });

  it("reports corners for handles and validates untrusted layers", () => {
    const l = createImageLayer("a", "A");
    const c = imageLayerCorners(l, 2, 200, 100); // 0.5 short-edge wide, 2:1 → 50 × 25 px around the centre
    expect(c[0]![0] * 200).toBeCloseTo(75, 6);
    expect(c[2]![1] * 100).toBeCloseTo(62.5, 6);
    const n = normalizeLayers([{ kind: "image" }, { kind: "image", image: { assetId: "x", width: 99, rotation: 999 } }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.image).toMatchObject({ assetId: "x", width: 10, rotation: 180 });
  });
});
