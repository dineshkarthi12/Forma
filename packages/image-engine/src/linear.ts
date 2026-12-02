import { linearToSrgb } from "@forma/color-engine";
import type { RgbaImage, RgbaImage16 } from "./types";

/** Linear-light RGB from a RAW development (interleaved, 0–65535). */
export interface LinearImage {
  width: number;
  height: number;
  data: Uint16Array;
}

let TO8: Uint8Array | null = null;
let TO16: Uint16Array | null = null;

/** Linear 16-bit → 8-bit sRGB RGBA (input to the editing engine). Shared by server and desktop RAW paths. */
export function linearToSrgb8(img: LinearImage): RgbaImage {
  if (!TO8) {
    TO8 = new Uint8Array(65536);
    for (let i = 0; i < 65536; i++) TO8[i] = Math.round(linearToSrgb(i / 65535) * 255);
  }
  const n = img.width * img.height;
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    out[p * 4] = TO8[img.data[p * 3]!]!;
    out[p * 4 + 1] = TO8[img.data[p * 3 + 1]!]!;
    out[p * 4 + 2] = TO8[img.data[p * 3 + 2]!]!;
    out[p * 4 + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Linear 16-bit → 16-bit sRGB RGBA (keeps the development's precision for 16-bit exports). */
export function linearToSrgb16(img: LinearImage): RgbaImage16 {
  if (!TO16) {
    TO16 = new Uint16Array(65536);
    for (let i = 0; i < 65536; i++) TO16[i] = Math.round(linearToSrgb(i / 65535) * 65535);
  }
  const n = img.width * img.height;
  const out = new Uint16Array(n * 4);
  for (let p = 0; p < n; p++) {
    out[p * 4] = TO16[img.data[p * 3]!]!;
    out[p * 4 + 1] = TO16[img.data[p * 3 + 1]!]!;
    out[p * 4 + 2] = TO16[img.data[p * 3 + 2]!]!;
    out[p * 4 + 3] = 65535;
  }
  return { width: img.width, height: img.height, data: out };
}
