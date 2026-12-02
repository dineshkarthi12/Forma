import { parseCube } from "@forma/color-engine";
import { defaultPhotoEdit, downscale, renderPhoto } from "@forma/image-engine";
import { parseDocument } from "@forma/project-core";
import sharp from "sharp";
import { addUsage, withTempDir, type WorkerContext } from "./context";
import { developRaw, encodeSrgb8, rawDevelopAvailable } from "./raw";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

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
    let source;
    if (asset.kind === "RAW" && rawDevelopAvailable()) {
      // Full-resolution development from the RAW itself (not the preview).
      const raw = await readAll((await ctx.storage.get(asset.originalKey)).body);
      source = await withTempDir(async (dir) => {
        const file = join(dir, asset.name.replace(/[^\w.-]/g, "_"));
        await writeFile(file, raw);
        return encodeSrgb8(await developRaw(file, dir));
      });
    } else {
      const key = asset.kind === "RAW" ? asset.previewKey : asset.originalKey;
      if (!key) throw new Error("No decodable image for this asset");
      const input = await readAll((await ctx.storage.get(key)).body);
      const { data, info } = await sharp(input, { limitInputPixels: 300_000_000 }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      source = { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
    }
    await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { progress: 0.3 } });
    await emit("RUNNING", 0.3);
    let out = renderPhoto(source, edit, { lut });
    if (params.maxEdge && Math.max(out.width, out.height) > params.maxEdge) out = downscale(out, params.maxEdge);
    await emit("RUNNING", 0.85);
    const img = sharp(Buffer.from(out.data.buffer, out.data.byteOffset, out.data.byteLength), { raw: { width: out.width, height: out.height, channels: 4 } });
    const fmt = job.preset.replace("photo-", "");
    const quality = params.quality ?? 92;
    const encoded =
      fmt === "png" ? await img.png().toBuffer() : fmt === "webp" ? await img.webp({ quality }).toBuffer() : await img.flatten({ background: "#000" }).jpeg({ quality, mozjpeg: true }).toBuffer();
    // Validate before publishing.
    const check = await sharp(encoded).metadata();
    if (check.width !== out.width || check.height !== out.height) throw new Error("Encoded image has unexpected dimensions");
    const outKey = `${job.workspaceId}/exports/${job.id}/${job.fileName.replace(/[^\w.-]+/g, "_").toLowerCase()}`;
    await ctx.storage.put(outKey, encoded, fmt === "png" ? "image/png" : fmt === "webp" ? "image/webp" : "image/jpeg");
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
