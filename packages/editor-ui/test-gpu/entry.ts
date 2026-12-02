import { NEUTRAL_GRADE } from "@forma/color-engine";
import { defaultPhotoEdit, maxCropForStraighten, patchPhotoEdit, renderPhoto, type PhotoEditPatch, type RgbaImage } from "@forma/image-engine";
import { GpuPhotoRenderer } from "../src/photo/gpu-renderer";

function testImage(w: number, h: number): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const band = Math.floor((x / w) * 6);
      // smooth hue bands × vertical luminance ramp + a neutral strip
      const hue = [[255, 80, 60], [240, 190, 70], [90, 200, 90], [60, 190, 210], [70, 90, 230], [200, 80, 200]][band]!;
      const k = y / h;
      const neutral = y > h * 0.8;
      data[i] = neutral ? (x / w) * 255 : hue[0]! * (0.15 + 0.85 * k);
      data[i + 1] = neutral ? (x / w) * 255 : hue[1]! * (0.15 + 0.85 * k);
      data[i + 2] = neutral ? (x / w) * 255 : hue[2]! * (0.15 + 0.85 * k);
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}

const CASES: Record<string, PhotoEditPatch> = {
  identity: {},
  tone: { basic: { exposure: 0.7, contrast: 35, highlights: -40, shadows: 30, whites: 10, blacks: -15, temperature: 25, tint: -10 } },
  shoulder: { basic: { exposure: 2 } },
  colour: { basic: { vibrance: 40, saturation: -20 }, hsl: { orange: { hue: 20, saturation: 30, luminance: 10 }, blue: { hue: -30, saturation: -40, luminance: -20 } } },
  curves: { toneCurve: { master: [{ x: 0, y: 0.05 }, { x: 0.3, y: 0.22 }, { x: 0.7, y: 0.8 }, { x: 1, y: 0.97 }], b: [{ x: 0, y: 0.1 }, { x: 1, y: 0.9 }] } },
  vignette: { effects: { vignette: -60, vignetteMidpoint: 40 }, basic: { exposure: 0.3 } },
  geometry: { geometry: { orientation: 90, flipH: true, straighten: 7, crop: maxCropForStraighten(192, 256, 7) } },
  grade: { grade: { ...NEUTRAL_GRADE, gain: { r: 0.15, g: 0, b: -0.1, y: 0 }, lift: { r: 0, g: 0.02, b: 0.04, y: 0 }, contrast: 0.2, saturation: 1.3, hueVsSat: [{ x: 0, y: 0.2 }, { x: 0.3, y: 0.5 }, { x: 1, y: 0.2 }] } },
};

(window as unknown as { golden: () => unknown }).golden = () => {
  const src = testImage(256, 192);
  const gpu = GpuPhotoRenderer.create();
  if (!gpu) return { error: "WebGL2 unavailable" };
  gpu.setSource(src);
  const results: Record<string, unknown> = {};
  for (const [name, patch] of Object.entries(CASES)) {
    const edit = patchPhotoEdit(defaultPhotoEdit(), patch);
    const cpu = renderPhoto(src, edit, { skipDetail: true });
    gpu.render(edit);
    const g = gpu.readPixels();
    if (g.width !== cpu.width || g.height !== cpu.height) { results[name] = { sizeMismatch: [cpu.width, cpu.height, g.width, g.height] }; continue; }
    const errs: number[] = [];
    for (let i = 0; i < cpu.data.length; i += 4) {
      if (cpu.data[i + 3]! < 250) continue; // outside-frame pixels
      for (let c = 0; c < 3; c++) errs.push(Math.abs(cpu.data[i + c]! - g.data[i + c]!));
    }
    errs.sort((a, b) => a - b);
    results[name] = {
      mean: errs.reduce((s, e) => s + e, 0) / errs.length,
      p99: errs[Math.floor(errs.length * 0.99)],
      max: errs[errs.length - 1],
    };
  }
  return results;
};
