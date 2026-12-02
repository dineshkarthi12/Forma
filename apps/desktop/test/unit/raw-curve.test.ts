import { describe, expect, it } from "vitest";
import { gammaCurveParams, inverseGammaTable, isRawName } from "../../src/renderer/src/raw";

describe("desktop RAW development curve", () => {
  it("reproduces dcraw's BT.709 gamma_curve(0.45, 4.5) constants", () => {
    const g = gammaCurveParams(0.45, 4.5);
    expect(g.toeEnd).toBeCloseTo(0.081, 3);
    expect(g.offset).toBeCloseTo(0.099, 3);
  });
  it("inverts LibRaw's encoded output back to linear light", () => {
    const inv = inverseGammaTable();
    // Values measured from libraw-wasm on the scene.dng fixture (grey, red, blue channels).
    expect(inv[26793]! / 65535).toBeCloseTo(0.18, 3);
    expect(inv[50739]! / 65535).toBeCloseTo(0.6, 3);
    expect(inv[54852]! / 65535).toBeCloseTo(0.7, 3);
    expect([inv[0], inv[65535]]).toEqual([0, 65535]);
    for (let i = 1; i < 65536; i++) expect(inv[i]! >= inv[i - 1]!).toBe(true);
  });
  it("recognises camera RAW names", () => {
    expect(["a.DNG", "b.cr3", "c.nef", "d.ARW"].every(isRawName)).toBe(true);
    expect(isRawName("e.jpg")).toBe(false);
  });
});
