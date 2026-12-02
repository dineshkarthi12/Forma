import type { MediaMetadataDto } from "@forma/shared";
import { probe, proxyArgs, runFfmpeg, thumbnailArgs } from "@forma/video-engine/node";
import exifr from "exifr";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { addUsage, downloadToTemp, withTempDir, type WorkerContext } from "./context";
import { developRaw, encodeSrgb8, rawDevelopAvailable } from "./raw";

const derivedKey = (workspaceId: string, assetId: string, name: string) => `${workspaceId}/derived/${assetId}/${name}`;

function shutterString(t?: number): string | undefined {
  if (!t) return undefined;
  return t >= 1 ? `${t}s` : `1/${Math.round(1 / t)}s`;
}

async function exifMetadata(file: string): Promise<Partial<MediaMetadataDto>> {
  try {
    const e = (await exifr.parse(file, { tiff: true, exif: true, gps: false })) as Record<string, unknown> | undefined;
    if (!e) return {};
    const camera = [e.Make, e.Model].filter(Boolean).join(" ").trim();
    return {
      camera: camera || undefined,
      lens: (e.LensModel as string) || undefined,
      iso: (e.ISO as number) || undefined,
      aperture: (e.FNumber as number) || undefined,
      shutter: shutterString(e.ExposureTime as number),
      focalLength: (e.FocalLength as number) || undefined,
      capturedAt: e.DateTimeOriginal instanceof Date ? e.DateTimeOriginal.toISOString() : undefined,
    };
  } catch {
    return {};
  }
}

/** Builds the audio waveform as 1000 peak buckets (0–1) for timeline drawing. */
async function waveformPeaks(ctx: WorkerContext, file: string, dir: string): Promise<number[]> {
  const raw = join(dir, "pcm.raw");
  await runFfmpeg(["-i", file, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", raw], ctx.ffmpeg);
  const buf = await readFile(raw);
  const n = buf.length >> 1;
  const buckets = 1000;
  const per = Math.max(1, Math.floor(n / buckets));
  const peaks: number[] = [];
  for (let b = 0; b < buckets && b * per < n; b++) {
    let m = 0;
    for (let i = b * per; i < Math.min(n, (b + 1) * per); i++) m = Math.max(m, Math.abs(buf.readInt16LE(i * 2)));
    peaks.push(Math.round((m / 32768) * 1000) / 1000);
  }
  return peaks;
}

/**
 * Processes an uploaded asset: metadata, thumbnail, preview and (video) proxy.
 * Idempotent — safe to retry.
 */
export async function processMedia(ctx: WorkerContext, assetId: string): Promise<void> {
  const asset = await ctx.prisma.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.deletedAt) return;
  const { workspaceId } = asset;
  try {
    await withTempDir(async (dir) => {
      const src = await downloadToTemp(ctx.storage, asset.originalKey, dir, asset.name);
      const meta: MediaMetadataDto & Record<string, unknown> = {};
      const keys: { thumbKey?: string; previewKey?: string; proxyKey?: string } = {};
      let derivedBytes = 0;
      const put = async (name: string, body: Buffer, type: string) => {
        const key = derivedKey(workspaceId, assetId, name);
        await ctx.storage.put(key, body, type);
        derivedBytes += body.length;
        return key;
      };

      if (asset.kind === "IMAGE") {
        const img = sharp(src, { failOn: "error", limitInputPixels: 300_000_000 }).rotate();
        const m = await img.metadata();
        const oriented = (m.orientation ?? 1) >= 5;
        meta.width = oriented ? m.height : m.width;
        meta.height = oriented ? m.width : m.height;
        meta.colorSpace = m.space;
        meta.bitDepth = m.depth === "ushort" ? 16 : m.depth === "float" ? 32 : 8;
        Object.assign(meta, await exifMetadata(src));
        keys.thumbKey = await put("thumb.jpg", await sharp(src).rotate().resize(480, 480, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(), "image/jpeg");
        keys.previewKey = await put("preview.jpg", await sharp(src).rotate().resize(2560, 2560, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(), "image/jpeg");
      } else if (asset.kind === "RAW") {
        Object.assign(meta, await exifMetadata(src));
        const tags = (await exifr.parse(src, { tiff: true }).catch(() => undefined)) as Record<string, number> | undefined;
        meta.width = tags?.ImageWidth ?? tags?.ExifImageWidth;
        meta.height = tags?.ImageHeight ?? tags?.ExifImageHeight;
        if (rawDevelopAvailable()) {
          // Real development (LibRaw): demosaic + camera WB → sRGB.
          const dev = encodeSrgb8(await developRaw(src, dir));
          meta.width = dev.width;
          meta.height = dev.height;
          meta.rawPreview = "developed";
          const raw = { raw: { width: dev.width, height: dev.height, channels: 4 as const } };
          const buf = Buffer.from(dev.data.buffer, dev.data.byteOffset, dev.data.byteLength);
          keys.thumbKey = await put("thumb.jpg", await sharp(buf, raw).resize(480, 480, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer(), "image/jpeg");
          keys.previewKey = await put("preview.jpg", await sharp(buf, raw).resize(2560, 2560, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer(), "image/jpeg");
        }
        // Fallback when LibRaw is not installed: the camera's embedded JPEG preview (labelled as such).
        const embedded = keys.previewKey ? undefined : await exifr.thumbnail(src).catch(() => undefined);
        if (!keys.previewKey) meta.rawPreview = embedded ? "embedded-jpeg" : "none";
        if (embedded) {
          const jpg = Buffer.from(embedded as Uint8Array);
          keys.thumbKey = await put("thumb.jpg", await sharp(jpg).rotate().resize(480, 480, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer(), "image/jpeg");
          keys.previewKey = await put("preview.jpg", await sharp(jpg).rotate().jpeg({ quality: 90 }).toBuffer(), "image/jpeg");
        }
      } else if (asset.kind === "VIDEO" || asset.kind === "AUDIO") {
        const p = await probe(src, ctx.ffprobe);
        meta.durationSec = p.durationSec;
        if (p.video) Object.assign(meta, { width: p.video.width, height: p.video.height, frameRate: Math.round(p.video.frameRate * 1000) / 1000, videoCodec: p.video.codec, colorSpace: p.video.colorSpace, bitDepth: p.video.bitDepth });
        if (p.audio) Object.assign(meta, { audioCodec: p.audio.codec, audioChannels: p.audio.channels, sampleRate: p.audio.sampleRate });
        meta.hasVideo = !!p.video;
        meta.hasAudio = !!p.audio;
        if (p.video) {
          const thumb = join(dir, "thumb.jpg");
          await runFfmpeg(thumbnailArgs(src, thumb, p.durationSec * 0.1), ctx.ffmpeg);
          keys.thumbKey = await put("thumb.jpg", await readFile(thumb), "image/jpeg");
          const proxy = join(dir, "proxy.mp4");
          await runFfmpeg(proxyArgs(src, proxy), ctx.ffmpeg);
          keys.proxyKey = await put("proxy.mp4", await readFile(proxy), "video/mp4");
        }
        if (p.audio) {
          const peaks = await waveformPeaks(ctx, src, dir);
          meta.waveformKey = await put("waveform.json", Buffer.from(JSON.stringify({ peaks, durationSec: p.durationSec })), "application/json");
        }
      }
      meta.sourceBytes = (await stat(src)).size;
      await ctx.prisma.$transaction([
        ctx.prisma.mediaMetadata.upsert({ where: { assetId }, create: { assetId, data: meta as object }, update: { data: meta as object } }),
        ctx.prisma.mediaAsset.update({ where: { id: assetId }, data: { ...keys, status: "READY", error: null } }),
      ]);
      await addUsage(ctx.prisma, workspaceId, derivedBytes);
      await ctx.publish?.({ type: "media.updated", workspaceId, assetId, status: "READY", projectId: asset.projectId });
    });
  } catch (e) {
    const msg = /heif|heic/i.test(String(e)) ? "HEIC/HEIF decoding is not available on this server" : (e as Error).message.slice(0, 500);
    await ctx.prisma.mediaAsset.update({ where: { id: assetId }, data: { status: "FAILED", error: msg } });
    await ctx.publish?.({ type: "media.updated", workspaceId, assetId, status: "FAILED", projectId: asset.projectId });
    throw e;
  }
}
