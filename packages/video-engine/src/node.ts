/**
 * Node-only helpers: run a compiled render and probe media with FFmpeg.
 * Imported via "@forma/video-engine/node" (never bundled into browsers).
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseProgress, type CompiledRender } from "./ffmpeg";

export interface RunOptions {
  ffmpegPath?: string;
  workDir: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export class RenderError extends Error {
  constructor(message: string, readonly stderr: string) {
    super(message);
    this.name = "RenderError";
  }
}

function runWithProgress(path: string, args: string[], durationSec: number, opts: RunOptions, onProgress: (f: number) => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(path, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let buf = "";
    proc.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const p = parseProgress(buf.slice(0, nl), durationSec);
        buf = buf.slice(nl + 1);
        if (p !== null) onProgress(p);
      }
    });
    proc.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-20000);
    });
    const abort = () => proc.kill("SIGTERM");
    opts.signal?.addEventListener("abort", abort, { once: true });
    proc.on("error", (e) => reject(new RenderError(`Could not start FFmpeg: ${e.message}`, stderr)));
    proc.on("close", (code) => {
      opts.signal?.removeEventListener("abort", abort);
      if (opts.signal?.aborted) reject(new RenderError("Render cancelled", stderr));
      else if (code === 0) resolve();
      else reject(new RenderError(`FFmpeg exited with code ${code}`, stderr));
    });
  });
}

/**
 * Runs a compiled render: helper files, then any analysis passes, then the
 * main encode. Progress is reported over the whole job (passes take the first
 * share, proportional to their media duration, weighted lighter than encoding).
 */
export async function runRender(compiled: CompiledRender, opts: RunOptions): Promise<void> {
  await mkdir(opts.workDir, { recursive: true });
  for (const f of compiled.files) await writeFile(join(opts.workDir, f.name), f.content);
  const ff = opts.ffmpegPath ?? "ffmpeg";
  const passes = compiled.passes ?? [];
  const weights = [...passes.map((p) => p.durationSec * 0.5), compiled.durationSec];
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let done = 0;
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i]!;
    await runWithProgress(ff, p.args, p.durationSec, opts, (f) => opts.onProgress?.((done + f * weights[i]!) / total));
    done += weights[i]!;
  }
  await runWithProgress(ff, compiled.args, compiled.durationSec, opts, (f) => opts.onProgress?.((done + f * compiled.durationSec) / total));
}

export interface ProbeResult {
  durationSec: number;
  formatName: string;
  video?: { codec: string; width: number; height: number; frameRate: number; pixFmt?: string; colorSpace?: string; bitDepth?: number };
  audio?: { codec: string; channels: number; sampleRate: number };
}

function parseRate(r: string | undefined): number {
  if (!r) return 0;
  const [a, b] = r.split("/").map(Number);
  return b ? a! / b : a ?? 0;
}

export async function probe(path: string, ffprobePath = "ffprobe"): Promise<ProbeResult> {
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn(ffprobePath, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path]);
    let s = "", e = "";
    p.stdout.on("data", (d: Buffer) => (s += d));
    p.stderr.on("data", (d: Buffer) => (e += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(s) : reject(new Error(e.trim() || `ffprobe exited ${code}`))));
  });
  const j = JSON.parse(out) as {
    format: { duration?: string; format_name: string };
    streams: Array<Record<string, string | number | undefined>>;
  };
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  return {
    durationSec: Number(j.format.duration ?? 0),
    formatName: j.format.format_name,
    video: v
      ? {
          codec: String(v.codec_name),
          width: Number(v.width),
          height: Number(v.height),
          frameRate: parseRate(String(v.avg_frame_rate ?? v.r_frame_rate)),
          pixFmt: v.pix_fmt ? String(v.pix_fmt) : undefined,
          colorSpace: v.color_space ? String(v.color_space) : undefined,
          bitDepth: v.bits_per_raw_sample ? Number(v.bits_per_raw_sample) : undefined,
        }
      : undefined,
    audio: a ? { codec: String(a.codec_name), channels: Number(a.channels), sampleRate: Number(a.sample_rate) } : undefined,
  };
}

/** Runs FFmpeg with arbitrary args (thumbnails, proxies). */
export function runFfmpeg(args: string[], ffmpegPath = "ffmpeg"): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ["-hide_banner", "-nostdin", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let e = "";
    p.stderr.on("data", (d: Buffer) => (e = (e + d).slice(-8000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new RenderError(`FFmpeg exited with code ${code}`, e))));
  });
}

/** Proxy (H.264, ≤720p) for smooth browser playback of heavy codecs. */
export function proxyArgs(input: string, output: string): string[] {
  return ["-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output];
}

/** Poster frame thumbnail (JPEG, 480px wide) from 10% into the clip. */
export function thumbnailArgs(input: string, output: string, atSec: number): string[] {
  return ["-ss", String(Math.max(0, atSec)), "-i", input, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", output];
}
