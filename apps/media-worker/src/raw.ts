import { linearToSrgb } from "@forma/color-engine";
import type { RgbaImage, RgbaImage16 } from "@forma/image-engine";
import { spawn, spawnSync } from "node:child_process";
import { copyFile, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

/**
 * Camera RAW development with LibRaw (`dcraw_emu` from libraw-bin):
 * AHD demosaic, camera white balance, sRGB primaries, linear 16-bit output
 * (`-4`). We parse the PPM ourselves and apply the sRGB transfer function, so
 * no tool in between colour-manages the data.
 */
export const DCRAW = process.env.DCRAW_EMU_PATH || "dcraw_emu";

let available: boolean | null = null;
export function rawDevelopAvailable(): boolean {
  if (available === null) {
    const r = spawnSync(DCRAW, [], { stdio: "ignore" });
    available = !r.error;
  }
  return available;
}

export interface LinearImage {
  width: number;
  height: number;
  /** Interleaved RGB, linear light, 0–65535. */
  data: Uint16Array;
}

/** Parses a binary PPM (P6), 8- or 16-bit. */
export function parsePpm(buf: Buffer): LinearImage {
  let off = 0;
  const fields: string[] = [];
  while (fields.length < 4) {
    while (off < buf.length && /\s/.test(String.fromCharCode(buf[off]!))) off++;
    if (buf[off] === 0x23) { while (buf[off] !== 0x0a) off++; continue; } // comment
    const start = off;
    while (off < buf.length && !/\s/.test(String.fromCharCode(buf[off]!))) off++;
    fields.push(buf.toString("ascii", start, off));
  }
  off++;
  const [magic, w, h, max] = [fields[0], Number(fields[1]), Number(fields[2]), Number(fields[3])];
  if (magic !== "P6" || !(w > 0 && h > 0) || !(max > 0 && max <= 65535)) throw new Error("Unsupported PPM from RAW developer");
  const n = w * h * 3;
  const data = new Uint16Array(n);
  const scale = 65535 / max;
  if (max > 255) for (let i = 0; i < n; i++) data[i] = Math.round(buf.readUInt16BE(off + i * 2) * scale);
  else for (let i = 0; i < n; i++) data[i] = Math.round(buf[off + i]! * scale);
  return { width: w, height: h, data };
}

/** Develops a RAW file (in `dir`, which must be private/temporary) to linear 16-bit RGB. */
export async function developRaw(file: string, dir: string): Promise<LinearImage> {
  const input = join(dir, `develop-${basename(file).replace(/[^\w.-]/g, "_")}`);
  if (input !== file) await copyFile(file, input);
  await new Promise<void>((resolve, reject) => {
    // -w camera WB · -o 1 sRGB primaries · -q 3 AHD · -4 linear 16-bit · PPM to <input>.ppm
    const p = spawn(DCRAW, ["-w", "-o", "1", "-q", "3", "-4", input], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d: Buffer) => (err = (err + d).slice(-4000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`RAW development failed (${code}): ${err.trim().slice(0, 300)}`))));
  });
  return parsePpm(await readFile(`${input}.ppm`));
}

const ENCODE16 = (() => {
  const t = new Uint8Array(65536);
  for (let i = 0; i < 65536; i++) t[i] = Math.round(linearToSrgb(i / 65535) * 255);
  return t;
})();

let ENCODE16TO16: Uint16Array | null = null;
/** Linear 16-bit → 16-bit sRGB RGBA (for 16-bit exports; keeps the development's precision). */
export function encodeSrgb16(img: LinearImage): RgbaImage16 {
  if (!ENCODE16TO16) {
    ENCODE16TO16 = new Uint16Array(65536);
    for (let i = 0; i < 65536; i++) ENCODE16TO16[i] = Math.round(linearToSrgb(i / 65535) * 65535);
  }
  const n = img.width * img.height;
  const out = new Uint16Array(n * 4);
  for (let p = 0; p < n; p++) {
    out[p * 4] = ENCODE16TO16[img.data[p * 3]!]!;
    out[p * 4 + 1] = ENCODE16TO16[img.data[p * 3 + 1]!]!;
    out[p * 4 + 2] = ENCODE16TO16[img.data[p * 3 + 2]!]!;
    out[p * 4 + 3] = 65535;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Linear 16-bit → 8-bit sRGB RGBA (input to the editing engine and preview encoder). */
export function encodeSrgb8(img: LinearImage): RgbaImage {
  const n = img.width * img.height;
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    out[p * 4] = ENCODE16[img.data[p * 3]!]!;
    out[p * 4 + 1] = ENCODE16[img.data[p * 3 + 1]!]!;
    out[p * 4 + 2] = ENCODE16[img.data[p * 3 + 2]!]!;
    out[p * 4 + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}
