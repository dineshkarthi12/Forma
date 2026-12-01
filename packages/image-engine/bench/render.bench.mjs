// Measures pipeline throughput. Run: node bench/render.bench.mjs
import { renderPhoto, patchPhotoEdit, defaultPhotoEdit } from "../dist/index.js";
const sizes = [[1600, 1067], [4000, 3000]];
const edit = patchPhotoEdit(defaultPhotoEdit(), {
  basic: { exposure: 0.5, contrast: 20, highlights: -30, shadows: 25, temperature: 10, vibrance: 20 },
  hsl: { orange: { hue: 5, saturation: 10, luminance: 5 } },
  detail: { sharpenAmount: 40, sharpenRadius: 1, denoise: 20, colorDenoise: 25 },
  effects: { vignette: -20, vignetteMidpoint: 50 },
});
for (const [w, h] of sizes) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 2654435761) >>> 24;
  const src = { width: w, height: h, data };
  renderPhoto(src, edit, { scale: 0.25 }); // warm-up
  for (const [label, opts] of [["tone only", { skipDetail: true }], ["full", {}]]) {
    const t = performance.now();
    renderPhoto(src, edit, opts);
    console.log(`${w}x${h} ${(w * h / 1e6).toFixed(1)}MP ${label}: ${(performance.now() - t).toFixed(0)} ms`);
  }
}
