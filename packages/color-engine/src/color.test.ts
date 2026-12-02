import { describe, expect, it } from "vitest";
import {
  applyLut, bakeCurve, compileGrade, computeHistogram, computeParade, computeVectorscope, computeWaveform,
  channelStats, formatCube, identityLut3D, linearToSrgb, linearToSrgbFast, matchShot, monotoneCurve,
  NEUTRAL_GRADE, parseCube, srgbToLinear, whiteBalanceGains, hueCurve, type ColorGrade,
} from "./index";

const px = (...v: number[]) => new Float32Array(v);
const grade = (patch: Partial<ColorGrade>): ColorGrade => ({ ...NEUTRAL_GRADE, ...patch });

describe("transfer functions", () => {
  it("round-trips sRGB ↔ linear", () => {
    for (let v = 0; v <= 1; v += 0.05) expect(linearToSrgb(srgbToLinear(v))).toBeCloseTo(v, 6);
  });
  it("18% grey encodes to ~0.461 sRGB", () => {
    expect(linearToSrgb(0.18)).toBeCloseTo(0.4613, 3);
  });
  it("fast encoder matches exact encoder", () => {
    for (let v = 0; v <= 1; v += 0.001) expect(Math.abs(linearToSrgbFast(v) - linearToSrgb(v))).toBeLessThan(2e-4);
  });
  it("white balance preserves luminance and warms with positive temperature", () => {
    const [r, g, b] = whiteBalanceGains(50, 0);
    expect(r).toBeGreaterThan(1);
    expect(b).toBeLessThan(1);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(1, 6);
    expect(whiteBalanceGains(0, 0)).toEqual([1, 1, 1]);
  });
});

describe("curves", () => {
  it("identity curve is identity", () => {
    const f = monotoneCurve([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
    for (let x = 0; x <= 1; x += 0.1) expect(f(x)).toBeCloseTo(x, 6);
  });
  it("passes through control points and stays monotone (no overshoot)", () => {
    const pts = [{ x: 0, y: 0 }, { x: 0.25, y: 0.15 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.85 }, { x: 1, y: 1 }];
    const f = monotoneCurve(pts);
    for (const p of pts) expect(f(p.x)).toBeCloseTo(p.y, 6);
    let prev = -1;
    for (let x = 0; x <= 1; x += 0.001) {
      const y = f(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
  });
  it("bakes to a LUT", () => {
    const lut = bakeCurve([{ x: 0, y: 1 }, { x: 1, y: 0 }], 11);
    expect(lut[0]).toBeCloseTo(1);
    expect(lut[10]).toBeCloseTo(0);
    expect(lut[5]).toBeCloseTo(0.5);
  });
  it("hue curves wrap around red", () => {
    const f = hueCurve([{ x: 0.02, y: 0.8 }, { x: 0.5, y: 0.5 }]);
    expect(f(0.99)).toBeGreaterThan(0.6); // near the 0.02 point via wrap
  });
});

describe("grade", () => {
  it("neutral grade is identity", () => {
    const f = compileGrade(NEUTRAL_GRADE);
    const p = px(0.1, 0.5, 0.9);
    f(p, 0);
    expect(Array.from(p).map((v) => +v.toFixed(5))).toEqual([0.1, 0.5, 0.9]);
  });
  it("gain scales highlights, lift raises shadows, offset shifts all", () => {
    const g = compileGrade(grade({ gain: { r: 0, g: 0, b: 0, y: -0.5 } }));
    const p = px(1, 0.5, 0);
    g(p, 0);
    expect(p[0]).toBeCloseTo(0.5);
    expect(p[1]).toBeCloseTo(0.25);
    const l = compileGrade(grade({ lift: { r: 0.2, g: 0, b: 0, y: 0 } }));
    const q = px(0, 0, 1);
    l(q, 0);
    expect(q[0]).toBeCloseTo(0.2); // black lifted in red
    expect(q[2]).toBeCloseTo(1); // white unaffected by lift
    const o = compileGrade(grade({ offset: { r: 0, g: 0, b: 0, y: 0.1 } }));
    const s = px(0.2, 0.2, 0.2);
    o(s, 0);
    expect(s[0]).toBeCloseTo(0.3);
  });
  it("positive gamma brightens midtones but keeps endpoints", () => {
    const f = compileGrade(grade({ gamma: { r: 0, g: 0, b: 0, y: 0.3 } }));
    const p = px(0, 0.5, 1);
    f(p, 0);
    expect(p[0]).toBeCloseTo(0);
    expect(p[1]).toBeGreaterThan(0.55);
    expect(p[2]).toBeCloseTo(1);
  });
  it("contrast pivots around the pivot point", () => {
    const f = compileGrade(grade({ contrast: 0.5, pivot: 0.5 }));
    const p = px(0.5, 0.4, 0.6);
    f(p, 0);
    expect(p[0]).toBeCloseTo(0.5);
    expect(p[1]).toBeLessThan(0.4);
    expect(p[2]).toBeGreaterThan(0.6);
  });
  it("saturation 0 produces Rec.709 luma grey", () => {
    const f = compileGrade(grade({ saturation: 0 }));
    const p = px(1, 0, 0);
    f(p, 0);
    expect(p[0]).toBeCloseTo(0.2126, 4);
    expect(p[1]).toBeCloseTo(0.2126, 4);
  });
  it("hue vs saturation desaturates only the targeted hue", () => {
    const f = compileGrade(grade({ hueVsSat: [{ x: 0, y: 0 }, { x: 0.33, y: 0.5 }, { x: 0.66, y: 0.5 }] }));
    const red = px(0.8, 0.2, 0.2);
    f(red, 0);
    expect(Math.abs(red[0]! - red[1]!)).toBeLessThan(0.05);
    const green = px(0.2, 0.8, 0.2);
    f(green, 0);
    expect(green[1]! - green[0]!).toBeGreaterThan(0.5);
  });
});

describe("LUTs", () => {
  it("identity 3D LUT round-trips through .cube text", () => {
    const lut = parseCube(formatCube(identityLut3D(5)));
    expect(lut.kind).toBe("3D");
    expect(lut.size).toBe(5);
    const p = px(0.13, 0.57, 0.91);
    applyLut(lut, p, 0);
    expect(p[0]).toBeCloseTo(0.13, 5);
    expect(p[1]).toBeCloseTo(0.57, 5);
    expect(p[2]).toBeCloseTo(0.91, 5);
  });
  it("applies a 1D inverting LUT with interpolation", () => {
    const lut = parseCube("TITLE \"Invert\"\nLUT_1D_SIZE 2\n1 1 1\n0 0 0\n");
    expect(lut.title).toBe("Invert");
    const p = px(0.25, 0.5, 1);
    applyLut(lut, p, 0);
    expect(Array.from(p)).toEqual([0.75, 0.5, 0]);
  });
  it("interpolates a 3D channel-swap LUT trilinearly", () => {
    const base = identityLut3D(2);
    for (let i = 0; i < base.data.length; i += 3) {
      const r = base.data[i]!;
      base.data[i] = base.data[i + 2]!;
      base.data[i + 2] = r;
    }
    const p = px(0.2, 0.4, 0.9);
    applyLut(base, p, 0);
    expect(p[0]).toBeCloseTo(0.9);
    expect(p[2]).toBeCloseTo(0.2);
  });
  it("rejects malformed files with useful errors", () => {
    expect(() => parseCube("LUT_3D_SIZE 2\n0 0 0\n")).toThrow(/Expected 8 entries/);
    expect(() => parseCube("0 0 0\n")).toThrow(/Missing LUT/);
    expect(() => parseCube("LUT_3D_SIZE 1000\n")).toThrow(/Invalid LUT size/);
    expect(() => parseCube("LUT_1D_SIZE 2\n0 0 x\n1 1 1\n")).toThrow(/line 2/);
  });
});

function image(w: number, h: number, fill: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}

describe("scopes (computed from real pixels)", () => {
  it("histogram counts every pixel and detects clipping", () => {
    const img = image(10, 10, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255]));
    const h = computeHistogram(img);
    expect(h.samples).toBe(100);
    expect(h.luma[0]).toBe(50);
    expect(h.luma[255]).toBe(50);
    expect(h.clippedShadows).toBeCloseTo(0.5);
    expect(h.clippedHighlights).toBeCloseTo(0.5);
  });
  it("waveform reflects a horizontal luma ramp", () => {
    const img = image(256, 4, (x) => [x, x, x]);
    const w = computeWaveform(img, 256);
    // column c should have all its samples at level c
    for (const c of [0, 100, 255]) expect(w.data[c * 256 + c]).toBe(4);
  });
  it("parade separates channels", () => {
    const img = image(8, 8, () => [255, 0, 128]);
    const p = computeParade(img, 8);
    expect(p.r.data[255]).toBe(8);
    expect(p.g.data[0]).toBe(8);
    expect(p.b.data[128]).toBe(8);
  });
  it("vectorscope puts neutral at centre and red up-right of centre", () => {
    const grey = computeVectorscope(image(4, 4, () => [128, 128, 128]), 64);
    expect(grey.data[32 * 64 + 32]).toBe(16);
    const red = computeVectorscope(image(1, 1, () => [255, 0, 0]), 64);
    const idx = red.data.findIndex((v) => v > 0);
    const x = idx % 64, y = Math.floor(idx / 64);
    expect(y).toBeLessThan(32); // +Cr is up
    expect(x).toBeLessThan(32); // red has negative Cb
  });
  it("shot matching maps source statistics onto the reference", () => {
    const src = image(16, 16, (x) => [40 + x * 4, 40 + x * 4, 40 + x * 4]);
    const ref = image(16, 16, (x) => [90 + x * 8, 80 + x * 8, 70 + x * 8]);
    const m = matchShot(channelStats(src, 1), channelStats(ref, 1));
    const f = compileGrade(grade({ gain: m.gain, offset: m.offset }));
    const p = px(100 / 255, 100 / 255, 100 / 255); // source x=15
    f(p, 0);
    expect(p[0]! * 255).toBeCloseTo(90 + 15 * 8, 0);
    expect(p[2]! * 255).toBeCloseTo(70 + 15 * 8, 0);
  });
});

describe("normalizeGrade", () => {
  it("clamps hostile values and fills defaults", async () => {
    const { normalizeGrade } = await import("./index");
    const g = normalizeGrade({ gain: { r: 99, g: "x" }, saturation: -5, hueVsSat: [{ x: 2, y: Number.NaN }] });
    expect(g.gain).toEqual({ r: 2, g: 0, b: 0, y: 0 });
    expect(g.saturation).toBe(0);
    expect(g.hueVsSat).toEqual([{ x: 1, y: 0.5 }]);
    expect(normalizeGrade(undefined)).toEqual(NEUTRAL_GRADE);
  });
});

describe("bakeLut3D", () => {
  it("reproduces a grade within LUT interpolation error", async () => {
    const { bakeLut3D, compileGrade, applyLut, NEUTRAL_GRADE } = await import("./index");
    const grade = { ...NEUTRAL_GRADE, gain: { r: 0.2, g: -0.05, b: -0.1, y: 0 }, lift: { r: 0, g: 0.03, b: 0.05, y: 0 }, contrast: 0.2, saturation: 1.2 };
    const f = compileGrade(grade);
    const lut = bakeLut3D(f, 65);
    let maxErr = 0, sum = 0, n = 0;
    for (let i = 0; i < 500; i++) {
      const a = new Float32Array([Math.random(), Math.random(), Math.random()]);
      const b = new Float32Array(a);
      f(a, 0);
      applyLut(lut, b, 0);
      for (let c = 0; c < 3; c++) {
        const e = Math.abs(Math.min(1, Math.max(0, a[c]!)) - b[c]!);
        maxErr = Math.max(maxErr, e);
        sum += e;
        n++;
      }
    }
    // Measured: 65³ → max ≈ 1.8, mean ≈ 0.02 8-bit code values.
    expect(maxErr * 255).toBeLessThan(2.5);
    expect((sum / n) * 255).toBeLessThan(0.1);
  });
});
