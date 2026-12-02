import { describe, expect, it } from "vitest";
import { applyRetouch, defaultPhotoEdit, findRetouchSource, normalizeRetouch, patchPhotoEdit, renderPhoto, renderPhoto16, widen16, type RetouchSpot, type RgbaImage } from "./index";

/** W×H image from a per-pixel function returning grey 0–255. */
const make = (W: number, H: number, f: (x: number, y: number) => number): RgbaImage => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x, y); data.set([v, v, v, 255], (y * W + x) * 4); }
  return { width: W, height: H, data };
};
const g = (img: RgbaImage, x: number, y: number) => img.data[(y * img.width + x) * 4]!;
const spot = (p: Partial<RetouchSpot>): RetouchSpot => ({ id: "s", mode: "heal", x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, radius: 0.05, feather: 0, opacity: 1, ...p });
/** Max |a − b| over the disc of radius r around (cx, cy). */
const discErr = (a: RgbaImage, b: RgbaImage, cx: number, cy: number, r: number) => {
  let m = 0;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) m = Math.max(m, Math.abs(g(a, x, y) - g(b, x, y)));
  return m;
};

describe("spot healing and cloning", () => {
  // Smooth lighting gradient (left dark → right bright) with a dark blemish at (100, 60).
  const clean = make(200, 120, (x) => 60 + x * 0.6);
  const blemished = make(200, 120, (x, y) => (Math.hypot(x - 100, y - 60) < 6 ? 20 : 60 + x * 0.6));

  it("clone copies the sample area exactly (hard edge)", () => {
    const out = applyRetouch(blemished, [spot({ mode: "clone", x: 100 / 200, y: 60 / 120, sx: 100 / 200, sy: 20 / 120, radius: 10 / 120 })]);
    expect(discErr(out, clean, 100, 60, 8)).toBeLessThanOrEqual(1); // same column, so same brightness
    expect(blemished.data[(60 * 200 + 100) * 4]).toBe(20); // source untouched (non-destructive)
  });

  it("heal removes a blemish and matches the surrounding tone even from a differently lit sample", () => {
    const s = { x: 100 / 200, y: 60 / 120, sx: 40 / 200, sy: 60 / 120, radius: 10 / 120 }; // sample is 36 levels darker
    const healed = applyRetouch(blemished, [spot({ ...s, mode: "heal" })]);
    const cloned = applyRetouch(blemished, [spot({ ...s, mode: "clone" })]);
    expect(discErr(healed, clean, 100, 60, 8)).toBeLessThanOrEqual(3);
    expect(discErr(cloned, clean, 100, 60, 8)).toBeGreaterThan(30); // clone carries the darker tone
  });

  it("heal keeps the sample's texture", () => {
    const tex = (x: number, y: number) => 120 + ((x * 7 + y * 13) % 5) * 6 - 12; // fine deterministic texture
    const img = make(200, 120, (x, y) => (Math.hypot(x - 100, y - 60) < 6 ? 30 : tex(x, y)));
    const out = applyRetouch(img, [spot({ x: 0.5, y: 0.5, sx: 50 / 200, sy: 60 / 120, radius: 10 / 120 })]);
    let sd = 0, n = 0, mean = 0;
    const vals: number[] = [];
    for (let y = 55; y <= 65; y++) for (let x = 95; x <= 105; x++) vals.push(g(out, x, y));
    mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    for (const v of vals) { sd += (v - mean) ** 2; n++; }
    expect(Math.abs(mean - 120)).toBeLessThan(4);
    expect(Math.sqrt(sd / n)).toBeGreaterThan(5); // texture, not a flat smear
  });

  it("feather and opacity blend the edge and strength", () => {
    const half = applyRetouch(blemished, [spot({ mode: "clone", x: 0.5, y: 0.5, sx: 0.5, sy: 20 / 120, radius: 10 / 120, opacity: 0.5 })]);
    expect(Math.abs(g(half, 100, 60) - (20 + 120) / 2)).toBeLessThanOrEqual(1);
    const soft = applyRetouch(blemished, [spot({ mode: "clone", x: 0.5, y: 0.5, sx: 0.5, sy: 20 / 120, radius: 10 / 120, feather: 1 })]);
    expect(g(soft, 100, 60)).toBeGreaterThanOrEqual(118); // ~full strength at the centre
    const hard = applyRetouch(blemished, [spot({ mode: "clone", x: 0.5, y: 0.5, sx: 0.5, sy: 20 / 120, radius: 10 / 120 })]);
    // Inside the blemish but away from the centre: the soft edge only partly replaces it.
    expect(g(soft, 105, 60)).toBeLessThan(g(hard, 105, 60) - 10);
    expect(g(soft, 105, 60)).toBeGreaterThan(20 + 10);
  });

  it("is applied to source pixels, so spots stay on the content through geometry", () => {
    const edit = patchPhotoEdit(defaultPhotoEdit(), { retouch: [spot({ mode: "clone", x: 0.5, y: 0.5, sx: 0.5, sy: 20 / 120, radius: 10 / 120 })], geometry: { flipH: true, flipV: true } });
    const out = renderPhoto(blemished, edit);
    expect(Math.abs(g(out, 99, 59) - (60 + 100 * 0.6))).toBeLessThanOrEqual(2); // blemish gone at the flipped position
  });

  it("works on 16-bit sources", () => {
    const edit = patchPhotoEdit(defaultPhotoEdit(), { retouch: [spot({ x: 0.5, y: 0.5, sx: 40 / 200, sy: 0.5, radius: 10 / 120 })] });
    const out = renderPhoto16(widen16(blemished), edit);
    expect(Math.abs(out.data[(60 * 200 + 100) * 4]! / 257 - 120)).toBeLessThan(3);
  });

  it("caches the retouched source per spot list", () => {
    const spots = [spot({ x: 0.5, y: 0.5, sx: 0.3, sy: 0.5 })];
    expect(applyRetouch(blemished, spots)).toBe(applyRetouch(blemished, spots));
    expect(applyRetouch(blemished, [])).toBe(blemished);
  });

  it("auto-picks a sample whose surroundings match the target", () => {
    // Vertical stripes every 10 px: the best sample is straight above/below (same stripe phase).
    const img = make(240, 240, (x) => (x % 10 < 5 ? 40 : 200));
    const { sx, sy } = findRetouchSource(img, 122 / 240, 120 / 240, 12 / 240);
    expect(Math.abs(((sx * 240 - 122) % 10 + 10) % 10)).toBeLessThan(1.5); // same stripe phase
    expect(Math.hypot(sx * 240 - 122, sy * 240 - 120)).toBeGreaterThan(24); // doesn't overlap the target
  });

  it("validates untrusted spots", () => {
    const r = normalizeRetouch([{ mode: "evil", x: 9, radius: 5, opacity: -1 }, null, "x", ...Array.from({ length: 300 }, () => ({}))]);
    expect(r).toHaveLength(200);
    expect(r[0]).toMatchObject({ mode: "heal", x: 1, radius: 0.25, opacity: 0 });
    expect(defaultPhotoEdit().retouch).toEqual([]);
  });
});
