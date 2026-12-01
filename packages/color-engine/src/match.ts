import type { PixelSource } from "./scopes";
import { SRGB8_TO_LINEAR } from "./transfer";
import type { Wheel } from "./grade";

export interface ChannelStats {
  mean: [number, number, number];
  std: [number, number, number];
}

/** Per-channel mean / standard deviation in gamma-encoded 0–1 space. */
export function channelStats(src: PixelSource, step = 2): ChannelStats {
  const sum = [0, 0, 0], sq = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < src.height; y += step)
    for (let x = 0; x < src.width; x += step) {
      const i = (y * src.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = src.data[i + c]! / 255;
        sum[c]! += v;
        sq[c]! += v * v;
      }
      n++;
    }
  const mean = sum.map((s) => s / Math.max(1, n)) as [number, number, number];
  const std = sq.map((s, c) => Math.sqrt(Math.max(0, s / Math.max(1, n) - mean[c]! ** 2))) as [number, number, number];
  return { mean, std };
}

/**
 * Shot matching: solves per-channel gain and offset so the source shot's
 * mean and spread match the reference shot (Reinhard-style statistics transfer).
 * Returns wheels for the grade's `gain` and `offset` controls.
 */
export function matchShot(source: ChannelStats, reference: ChannelStats): { gain: Wheel; offset: Wheel } {
  const gains: number[] = [], offsets: number[] = [];
  for (let c = 0; c < 3; c++) {
    const k = source.std[c]! > 1e-4 ? reference.std[c]! / source.std[c]! : 1;
    const kc = Math.min(3, Math.max(0.33, k));
    gains.push(kc - 1);
    offsets.push(reference.mean[c]! - source.mean[c]! * kc);
  }
  return {
    gain: { r: gains[0]!, g: gains[1]!, b: gains[2]!, y: 0 },
    offset: { r: offsets[0]!, g: offsets[1]!, b: offsets[2]!, y: 0 },
  };
}

/** Mean linear-light luminance — used for auto exposure. */
export function meanLinearLuminance(src: PixelSource, step = 2): number {
  let s = 0, n = 0;
  for (let y = 0; y < src.height; y += step)
    for (let x = 0; x < src.width; x += step) {
      const i = (y * src.width + x) * 4;
      s += 0.2126 * SRGB8_TO_LINEAR[src.data[i]!]! + 0.7152 * SRGB8_TO_LINEAR[src.data[i + 1]!]! + 0.0722 * SRGB8_TO_LINEAR[src.data[i + 2]!]!;
      n++;
    }
  return n ? s / n : 0;
}
