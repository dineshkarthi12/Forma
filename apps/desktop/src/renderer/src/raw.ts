import { linearToSrgb8, type RgbaImage } from "@forma/image-engine";
import LibRaw from "libraw-wasm";

/** Camera RAW extensions the desktop app develops locally (LibRaw compiled to WebAssembly). */
export const RAW_EXTENSIONS = ["dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2", "pef", "srw"] as const;

export function isRawName(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return (RAW_EXTENSIONS as readonly string[]).includes(ext);
}

/** LibRaw's output curve: dcraw's gamma_curve(pwr, ts) constants (g[0..4]). */
export function gammaCurveParams(pwr: number, ts: number) {
  const g = [pwr, ts, 0, 0, 0];
  const bnd = [0, 0];
  bnd[ts >= 1 ? 1 : 0] = 1;
  if (ts && (ts - 1) * (pwr - 1) <= 0) {
    for (let i = 0; i < 48; i++) {
      g[2] = (bnd[0]! + bnd[1]!) / 2;
      bnd[(Math.pow(g[2] / ts, -pwr) - 1) / pwr - 1 / g[2] > -1 ? 1 : 0] = g[2];
    }
    g[3] = g[2]! / ts;
    g[4] = g[2]! * (1 / pwr - 1);
  }
  return { pwr, ts, toeEnd: g[2]!, offset: g[4]! };
}

/** Inverse of LibRaw's 16-bit output curve → linear 16-bit, as a 65536-entry table. */
export function inverseGammaTable(pwr = 0.45, ts = 4.5): Uint16Array {
  const { toeEnd, offset } = gammaCurveParams(pwr, ts);
  const t = new Uint16Array(65536);
  for (let i = 0; i < 65536; i++) {
    const v = i / 65535;
    const lin = v < toeEnd ? v / ts : Math.pow((v + offset) / (1 + offset), 1 / pwr);
    t[i] = Math.round(Math.min(1, Math.max(0, lin)) * 65535);
  }
  return t;
}

let INV: Uint16Array | null = null;

/**
 * Develops a RAW file to match the server (`dcraw_emu -w -o 1 -q 3 -4`): camera
 * white balance, sRGB primaries, AHD demosaic, 16-bit, no auto-brightening.
 * libraw-wasm 1.6.0 ignores the `gamm` setting and always applies LibRaw's
 * default BT.709 curve (0.45, 4.5), so we request that curve explicitly and
 * invert it exactly to recover linear light; our own encoder then applies sRGB.
 */
export async function developRaw(bytes: Uint8Array): Promise<RgbaImage> {
  const raw = new LibRaw();
  try {
    await raw.open(bytes as Uint8Array<ArrayBuffer>, { useCameraWb: true, outputColor: 1, outputBps: 16, noAutoBright: true, gamm: [0.45, 4.5], userQual: 3 });
    const img = await raw.imageData();
    if (!img) throw new Error("LibRaw returned no image");
    if (img.colors !== 3 || img.bits !== 16) throw new Error(`Unsupported RAW output (${img.colors} channels, ${img.bits}-bit)`);
    const enc = img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength / 2);
    INV ??= inverseGammaTable();
    const lin = new Uint16Array(enc.length);
    for (let i = 0; i < enc.length; i++) lin[i] = INV[enc[i]!]!;
    return linearToSrgb8({ width: img.width, height: img.height, data: lin });
  } finally {
    raw.dispose();
  }
}
