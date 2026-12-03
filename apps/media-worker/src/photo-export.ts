import { parseCube } from "@forma/color-engine";
import { defaultPhotoEdit, downscale, outputSize, renderPhoto, renderPhoto16, widen16, type RgbaImage } from "@forma/image-engine";
import { parseDocument } from "@forma/project-core";
import sharp from "sharp";
import { addUsage, withTempDir, type WorkerContext } from "./context";
import { encodePng16, encodeTiff16 } from "./encode16";
import { developRaw, encodeSrgb16, encodeSrgb8, rawDevelopAvailable, type LinearImage } from "./raw";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { enableTextShaping } from "@forma/image-engine/shaping";

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/**
 * Full-resolution render of a photo's saved (non-destructive) edit with the
 * same engine the editors use. Lets mobile edit on a preview and export at
 * full quality.
 */
export async function processPhotoExport(ctx: WorkerContext, exportJobId: string): Promise<void> {
  const job = await ctx.prisma.exportJob.findUnique({ where: { id: exportJobId } });
  if (!job || job.status === "CANCELLED" || job.status === "SUCCEEDED" || !job.assetId) return;
  const emit = (status: string, progress: number) =>
    ctx.publish?.({ type: "export.updated", workspaceId: job.workspaceId, exportJobId: job.id, projectId: job.projectId, status, progress });
  await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { status: "RUNNING", progress: 0.05, error: null } });
  await emit("RUNNING", 0.05);
  try {
    await enableTextShaping(); // Tamil text in overlays (HarfBuzz); falls back to unshaped glyphs if unavailable
    const params = (job.params ?? {}) as { quality?: number; maxEdge?: number };
    const asset = await ctx.prisma.mediaAsset.findFirst({ where: { id: job.assetId, workspaceId: job.workspaceId, deletedAt: null } });
    if (!asset) throw new Error("The photo no longer exists");
    const version = await ctx.prisma.projectVersion.findUniqueOrThrow({ where: { projectId_number: { projectId: job.projectId, number: job.version } } });
    const edit = parseDocument(version.document).photos[asset.id]?.edit ?? defaultPhotoEdit();
    let lut = null;
    if (edit.lutAssetId) {
      const l = await ctx.prisma.mediaAsset.findFirst({ where: { id: edit.lutAssetId, workspaceId: job.workspaceId, deletedAt: null } });
      if (l) lut = parseCube((await readAll((await ctx.storage.get(l.originalKey)).body)).toString("utf8"));
    }
    const bitDepth = (params as { bitDepth?: number }).bitDepth === 16 ? 16 : 8;
    const fmt = job.preset.replace("photo-", "");
    const quality = params.quality ?? 92;
    const isRaw = asset.kind === "RAW" && rawDevelopAvailable();
    let developed: LinearImage | null = null;
    if (isRaw) {
      // Full-resolution development from the RAW itself (not the preview).
      const raw = await readAll((await ctx.storage.get(asset.originalKey)).body);
      developed = await withTempDir(async (dir) => {
        const file = join(dir, asset.name.replace(/[^\w.-]/g, "_"));
        await writeFile(file, raw);
        return developRaw(file, dir);
      });
    }
    let source8: RgbaImage | null = null;
    if (!developed) {
      const key = asset.kind === "RAW" ? asset.previewKey : asset.originalKey;
      if (!key) throw new Error("No decodable image for this asset");
      const input = await readAll((await ctx.storage.get(key)).body);
      const { data, info } = await sharp(input, { limitInputPixels: 300_000_000 }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      source8 = { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
    }
    // Pictures placed by image layers: other assets of this workspace, decoded (≤ 4096 px).
    const layerImages: Record<string, RgbaImage> = {};
    for (const id of new Set(edit.layers.filter((l) => l.kind === "image" && l.image).map((l) => l.image!.assetId))) {
      const a = await ctx.prisma.mediaAsset.findFirst({ where: { id, workspaceId: job.workspaceId, deletedAt: null } });
      const key = a ? (a.kind === "RAW" ? a.previewKey : a.kind === "IMAGE" ? a.originalKey : null) : null;
      if (!key) continue; // missing pictures are skipped, as in the editor
      const bytes = await readAll((await ctx.storage.get(key)).body);
      const { data, info } = await sharp(bytes, { limitInputPixels: 300_000_000 }).rotate().resize(4096, 4096, { fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      layerImages[id] = { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
    }
    await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { progress: 0.3 } });
    await emit("RUNNING", 0.3);
    let encoded: Buffer;
    let outW: number, outH: number;
    if (bitDepth === 16) {
      // 16-bit end to end (8-bit sources are widened; RAW keeps its development's precision).
      const src16 = developed ? encodeSrgb16(developed) : widen16(source8!);
      const full = outputSize(src16.width, src16.height, edit.geometry);
      const scale = params.maxEdge && Math.max(full.width, full.height) > params.maxEdge ? params.maxEdge / Math.max(full.width, full.height) : 1;
      const out = renderPhoto16(src16, edit, { lut, scale, detailScale: scale, layerImages });
      await emit("RUNNING", 0.85);
      encoded = fmt === "tiff" ? encodeTiff16(out) : encodePng16(out);
      [outW, outH] = [out.width, out.height];
    } else {
      let out = renderPhoto(developed ? encodeSrgb8(developed) : source8!, edit, { lut, layerImages });
      if (params.maxEdge && Math.max(out.width, out.height) > params.maxEdge) out = downscale(out, params.maxEdge);
      await emit("RUNNING", 0.85);
      const img = sharp(Buffer.from(out.data.buffer, out.data.byteOffset, out.data.byteLength), { raw: { width: out.width, height: out.height, channels: 4 } });
      encoded =
        fmt === "png" ? await img.png().toBuffer() : fmt === "webp" ? await img.webp({ quality }).toBuffer() : await img.flatten({ background: "#000" }).jpeg({ quality, mozjpeg: true }).toBuffer();
      [outW, outH] = [out.width, out.height];
    }
    // Validate before publishing.
    const check = await sharp(encoded).metadata();
    if (check.width !== outW || check.height !== outH) throw new Error("Encoded image has unexpected dimensions");
    if (bitDepth === 16 && check.depth !== "ushort") throw new Error("Encoded image is not 16-bit");
    const outKey = `${job.workspaceId}/exports/${job.id}/${job.fileName.replace(/[^\w.-]+/g, "_").toLowerCase()}`;
    const type = fmt === "png" ? "image/png" : fmt === "webp" ? "image/webp" : fmt === "tiff" ? "image/tiff" : "image/jpeg";
    await ctx.storage.put(outKey, encoded, type);
    await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { status: "SUCCEEDED", progress: 1, outputKey: outKey, outputBytes: BigInt(encoded.length), finishedAt: new Date() } });
    await addUsage(ctx.prisma, job.workspaceId, encoded.length);
    await ctx.prisma.notification.create({ data: { userId: job.userId, type: "export", title: `Export ready: ${job.fileName}`, link: `/app/projects/${job.projectId}` } });
    await emit("SUCCEEDED", 1);
    await ctx.publish?.({ type: "notification", userId: job.userId, title: `Export ready: ${job.fileName}` });
  } catch (e) {
    await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 1000), finishedAt: new Date() } });
    await emit("FAILED", 0);
    throw e;
  }
}
