import type { CropRect, PhotoEdit, RgbaImage, RgbaImage16 } from "./types";

/** Size of the source after quarter-turn orientation. */
export function orientedSize(w: number, h: number, orientation: number): { width: number; height: number } {
  return orientation === 90 || orientation === 270 ? { width: h, height: w } : { width: w, height: h };
}

/** Output pixel dimensions of the cropped result at scale 1. */
export function outputSize(srcW: number, srcH: number, geometry: PhotoEdit["geometry"]): { width: number; height: number } {
  const o = orientedSize(srcW, srcH, geometry.orientation);
  return {
    width: Math.max(1, Math.round(o.width * geometry.crop.w)),
    height: Math.max(1, Math.round(o.height * geometry.crop.h)),
  };
}

/**
 * Largest centred crop of the given aspect ratio that stays fully inside the
 * frame after straightening by `angleDeg` — so rotation never exposes empty corners.
 */
export function maxCropForStraighten(frameW: number, frameH: number, angleDeg: number, aspect = frameW / frameH): CropRect {
  const a = Math.abs((angleDeg * Math.PI) / 180);
  const cos = Math.cos(a), sin = Math.sin(a);
  // Find largest w (h = w/aspect) whose rotated corners fit in frame.
  // The crop, rotated back by the straighten angle, must fit inside the source:
  //   w·cos + h·sin ≤ W  and  w·sin + h·cos ≤ H,  with h = w / aspect.
  const w = Math.min(frameW / (cos + sin / aspect), frameH / (sin + cos / aspect));
  const h = w / aspect;
  return { x: (frameW - w) / 2 / frameW, y: (frameH - h) / 2 / frameH, w: w / frameW, h: h / frameH };
}

/**
 * Renders orientation, flips, straighten and crop with bilinear resampling.
 * `scale` resizes the output (e.g. 0.25 for an interactive preview).
 * Pixels that fall outside the source are transparent black.
 */
export function renderGeometry(src: RgbaImage, geometry: PhotoEdit["geometry"], scale?: number): RgbaImage;
export function renderGeometry(src: RgbaImage16, geometry: PhotoEdit["geometry"], scale?: number): RgbaImage16;
export function renderGeometry(src: RgbaImage | RgbaImage16, geometry: PhotoEdit["geometry"], scale = 1): RgbaImage | RgbaImage16 {
  const { width: OW, height: OH } = orientedSize(src.width, src.height, geometry.orientation);
  const full = outputSize(src.width, src.height, geometry);
  const outW = Math.max(1, Math.round(full.width * scale));
  const outH = Math.max(1, Math.round(full.height * scale));
  const wide = src.data instanceof Uint16Array;
  const out = wide ? new Uint16Array(outW * outH * 4) : new Uint8ClampedArray(outW * outH * 4);
  const { crop, straighten, orientation, flipH, flipV } = geometry;
  const theta = (straighten * Math.PI) / 180;
  const cos = Math.cos(-theta), sin = Math.sin(-theta);
  const cx = OW / 2, cy = OH / 2;
  const sx = (crop.w * OW) / outW;
  const sy = (crop.h * OH) / outH;
  const x0 = crop.x * OW, y0 = crop.y * OH;
  const SW = src.width, SH = src.height, sd = src.data;
  // When downscaling a lot, average a small grid of samples to avoid aliasing.
  const ss = Math.min(4, Math.max(1, Math.floor(Math.min(sx, sy))));
  const isIdentityGeom = theta === 0 && orientation === 0 && !flipH && !flipV;

  // Fast path: pure integer crop at 1:1 — exact row copies, no resampling.
  if (isIdentityGeom && Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9 && Number.isInteger(x0) && Number.isInteger(y0)) {
    for (let oy = 0; oy < outH; oy++) {
      const start = ((y0 + oy) * SW + x0) * 4;
      out.set(sd.subarray(start, start + outW * 4), oy * outW * 4);
    }
    return { width: outW, height: outH, data: out } as RgbaImage | RgbaImage16;
  }

  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let jy = 0; jy < ss; jy++)
        for (let jx = 0; jx < ss; jx++) {
          // canvas point in oriented+straightened frame
          let px = x0 + (ox + (jx + 0.5) / ss) * sx;
          let py = y0 + (oy + (jy + 0.5) / ss) * sy;
          if (!isIdentityGeom) {
            // undo straighten rotation about centre
            const dx = px - cx, dy = py - cy;
            px = cx + dx * cos - dy * sin;
            py = cy + dx * sin + dy * cos;
            if (flipH) px = OW - px;
            if (flipV) py = OH - py;
            // undo quarter-turn orientation (clockwise) → source coordinates
            let qx = px, qy = py;
            if (orientation === 90) { qx = py; qy = SH - px; }
            else if (orientation === 180) { qx = SW - px; qy = SH - py; }
            else if (orientation === 270) { qx = SW - py; qy = px; }
            px = qx;
            py = qy;
          }
          // bilinear sample at pixel-centre coordinates
          const fx = px - 0.5, fy = py - 0.5;
          if (fx < -0.5 || fy < -0.5 || fx > SW - 0.5 || fy > SH - 0.5) continue;
          const ix = Math.floor(fx), iy = Math.floor(fy);
          const tx = fx - ix, ty = fy - iy;
          const x1 = Math.max(0, Math.min(SW - 1, ix)), x2 = Math.max(0, Math.min(SW - 1, ix + 1));
          const y1 = Math.max(0, Math.min(SH - 1, iy)), y2 = Math.max(0, Math.min(SH - 1, iy + 1));
          const i11 = (y1 * SW + x1) * 4, i21 = (y1 * SW + x2) * 4, i12 = (y2 * SW + x1) * 4, i22 = (y2 * SW + x2) * 4;
          const w11 = (1 - tx) * (1 - ty), w21 = tx * (1 - ty), w12 = (1 - tx) * ty, w22 = tx * ty;
          r += sd[i11]! * w11 + sd[i21]! * w21 + sd[i12]! * w12 + sd[i22]! * w22;
          g += sd[i11 + 1]! * w11 + sd[i21 + 1]! * w21 + sd[i12 + 1]! * w12 + sd[i22 + 1]! * w22;
          b += sd[i11 + 2]! * w11 + sd[i21 + 2]! * w21 + sd[i12 + 2]! * w12 + sd[i22 + 2]! * w22;
          a += sd[i11 + 3]! * w11 + sd[i21 + 3]! * w21 + sd[i12 + 3]! * w12 + sd[i22 + 3]! * w22;
        }
      const n = ss * ss;
      const o = (oy * outW + ox) * 4;
      // Uint8ClampedArray rounds on assignment; Uint16Array truncates, so round explicitly.
      out[o] = wide ? Math.round(r / n) : r / n;
      out[o + 1] = wide ? Math.round(g / n) : g / n;
      out[o + 2] = wide ? Math.round(b / n) : b / n;
      out[o + 3] = wide ? Math.round(a / n) : a / n;
    }
  }
  return { width: outW, height: outH, data: out } as RgbaImage | RgbaImage16;
}
