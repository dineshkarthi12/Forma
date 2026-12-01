/**
 * Spatial (neighbourhood) operations on gamma-encoded Float32 RGB buffers
 * (3 floats per pixel). Separable box blurs approximate a Gaussian.
 */

/** In-place separable box blur of one plane. */
function boxBlurPlane(plane: Float32Array, w: number, h: number, radius: number, tmp: Float32Array) {
  if (radius < 1) return;
  const r = radius;
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += plane[row + Math.min(w - 1, Math.max(0, k))]!;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv;
      acc += plane[row + Math.min(w - 1, x + r + 1)]! - plane[row + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x]!;
    for (let y = 0; y < h; y++) {
      plane[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
    }
  }
}

/** Approximate Gaussian blur with sigma ≈ radius via three box passes. */
export function gaussianBlurPlane(plane: Float32Array, w: number, h: number, sigma: number): void {
  if (sigma <= 0.3) return;
  // box sizes for 3-pass approximation (Kovesi)
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const tmp = new Float32Array(plane.length);
  for (let i = 0; i < n; i++) boxBlurPlane(plane, w, h, ((i < m ? wl : wu) - 1) / 2, tmp);
}

function toYCbCr(rgb: Float32Array, n: number) {
  const y = new Float32Array(n), cb = new Float32Array(n), cr = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const r = rgb[p * 3]!, g = rgb[p * 3 + 1]!, b = rgb[p * 3 + 2]!;
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    y[p] = Y;
    cb[p] = (b - Y) / 1.8556;
    cr[p] = (r - Y) / 1.5748;
  }
  return { y, cb, cr };
}

function fromYCbCr(rgb: Float32Array, y: Float32Array, cb: Float32Array, cr: Float32Array, n: number) {
  for (let p = 0; p < n; p++) {
    const Y = y[p]!;
    const r = Y + 1.5748 * cr[p]!;
    const b = Y + 1.8556 * cb[p]!;
    const g = (Y - 0.2126 * r - 0.0722 * b) / 0.7152;
    rgb[p * 3] = r;
    rgb[p * 3 + 1] = g;
    rgb[p * 3 + 2] = b;
  }
}

export interface DetailParams {
  sharpenAmount: number;
  sharpenRadius: number;
  denoise: number;
  colorDenoise: number;
}

/**
 * Noise reduction + sharpening, in place.
 *  - Colour NR: Gaussian blur of chroma planes (chroma noise is low-detail).
 *  - Luminance NR: edge-aware blend toward a blurred luma (weight falls off
 *    where the local difference is large, so edges survive).
 *  - Sharpen: unsharp mask on luma only (no colour fringing), with a small
 *    threshold so flat areas/noise are not amplified.
 * `pixelScale` scales radii for previews rendered below full resolution.
 */
export function applyDetail(rgb: Float32Array, w: number, h: number, d: DetailParams, pixelScale = 1): void {
  if (d.sharpenAmount === 0 && d.denoise === 0 && d.colorDenoise === 0) return;
  const n = w * h;
  const { y, cb, cr } = toYCbCr(rgb, n);
  if (d.colorDenoise > 0) {
    const s = (0.5 + (d.colorDenoise / 100) * 4) * pixelScale;
    gaussianBlurPlane(cb, w, h, s);
    gaussianBlurPlane(cr, w, h, s);
  }
  if (d.denoise > 0) {
    const blurred = new Float32Array(y);
    gaussianBlurPlane(blurred, w, h, (0.6 + (d.denoise / 100) * 2) * pixelScale);
    const strength = d.denoise / 100;
    const edge = 0.02 + strength * 0.08;
    for (let p = 0; p < n; p++) {
      const diff = blurred[p]! - y[p]!;
      const wgt = strength * Math.exp(-(diff * diff) / (edge * edge));
      y[p] = y[p]! + diff * wgt;
    }
  }
  if (d.sharpenAmount > 0) {
    const blurred = new Float32Array(y);
    gaussianBlurPlane(blurred, w, h, d.sharpenRadius * pixelScale);
    const amount = d.sharpenAmount / 100;
    const threshold = 0.004;
    for (let p = 0; p < n; p++) {
      const detail = y[p]! - blurred[p]!;
      if (Math.abs(detail) > threshold) y[p] = y[p]! + detail * amount;
    }
  }
  fromYCbCr(rgb, y, cb, cr, n);
}
