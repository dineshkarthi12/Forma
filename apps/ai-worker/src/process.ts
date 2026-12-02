import { AiProviderError, type AiInput, type AiOutput, type AiProvider, type AiRegistry } from "@forma/ai-adapters";
import { addUsage, downloadToTemp, withTempDir, type WorkerContext } from "@forma/media-worker";
import type { AiOperation } from "@forma/shared";
import { runFfmpeg } from "@forma/video-engine/node";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

/**
 * Classical image processing exposed as the "demo" provider. It performs a
 * real transform (Lanczos resampling, median filtering) but uses no
 * generative model; clients always label its results "Demo · not AI".
 */
export const classicalProvider: AiProvider = {
  id: "classical",
  name: "Classical processing (demo · not AI)",
  demo: true,
  operations: ["upscale", "denoise"],
  status: () => ({ available: true }),
  async run(input: AiInput): Promise<AiOutput> {
    if (!input.image) throw new AiProviderError("An input image is required", "classical", false);
    const img = sharp(Buffer.from(input.image.data)).rotate();
    const m = await img.metadata();
    if (input.operation === "upscale") {
      const factor = Math.min(4, Math.max(1.5, Number(input.params.factor ?? 2)));
      const w = Math.min(8000, Math.round((m.width ?? 0) * factor));
      const data = await img.resize({ width: w, kernel: "lanczos3" }).png().toBuffer();
      return { kind: "image", data, mimeType: "image/png" };
    }
    if (input.operation === "denoise") {
      const data = await img.median(3).png().toBuffer();
      return { kind: "image", data, mimeType: "image/png" };
    }
    throw new AiProviderError(`Demo mode does not support ${input.operation}`, "classical", false);
  },
};

const RESULT_LABEL: Partial<Record<AiOperation, string>> = {
  upscale: "upscaled", denoise: "denoised", "remove-background": "background removed", "remove-object": "object removed",
  "generative-fill": "generative fill", "generative-expand": "expanded", "text-to-image": "generated", "image-to-image": "variation",
};

export async function processAi(ctx: WorkerContext, registry: AiRegistry, jobId: string): Promise<void> {
  const job = await ctx.prisma.aIJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === "SUCCEEDED" || job.status === "CANCELLED") return;
  await ctx.prisma.aIJob.update({ where: { id: jobId }, data: { status: "RUNNING", progress: 0.05, attempts: { increment: 1 } } });
  try {
    const provider = job.provider === classicalProvider.id ? classicalProvider : registry.resolve(job.operation as AiOperation, job.provider);
    if (provider.demo !== job.demo) throw new AiProviderError("Provider labelling mismatch — refusing to run", provider.id, false);
    const input: AiInput = { operation: job.operation as AiOperation, prompt: job.prompt ?? undefined, params: (job.params ?? {}) as Record<string, unknown> };
    const source = job.inputAssetId ? await ctx.prisma.mediaAsset.findFirst({ where: { id: job.inputAssetId, workspaceId: job.workspaceId } }) : null;
    if (job.inputAssetId && !source) throw new AiProviderError("Input media no longer exists", provider.id, false);

    const output = await withTempDir(async (dir) => {
      if (source) {
        const file = await downloadToTemp(ctx.storage, source.originalKey, dir, source.name);
        if (job.operation === "caption-video") {
          const mp3 = join(dir, "audio.mp3");
          await runFfmpeg(["-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", mp3], ctx.ffmpeg);
          input.audio = { data: await readFile(mp3), mimeType: "audio/mpeg", fileName: "audio.mp3" };
        } else {
          // Normalise to PNG (providers and sharp both accept it; RAW uses the preview).
          const buf =
            source.kind === "RAW" && source.previewKey
              ? await readFile(await downloadToTemp(ctx.storage, source.previewKey, dir, "preview.jpg"))
              : await readFile(file);
          const png = await sharp(buf).rotate().png().toBuffer();
          const meta = await sharp(png).metadata();
          input.image = { data: png, mimeType: "image/png", width: meta.width, height: meta.height };
        }
      }
      return provider.run(input, {
        onProgress: (p) => void ctx.prisma.aIJob.update({ where: { id: jobId }, data: { progress: Math.max(0.05, Math.min(0.95, p)) } }).catch(() => undefined),
      });
    });

    if (output.kind === "text") {
      await ctx.prisma.aIJob.update({ where: { id: jobId }, data: { status: "SUCCEEDED", progress: 1, resultText: output.text, finishedAt: new Date() } });
    } else {
      const ext = output.mimeType.includes("png") ? "png" : output.mimeType.includes("webp") ? "webp" : output.mimeType.includes("mp4") ? "mp4" : "jpg";
      const base = (source?.name ?? "generated").replace(/\.[^.]+$/, "");
      const name = `${base} · ${RESULT_LABEL[job.operation as AiOperation] ?? job.operation}${job.demo ? " (demo)" : ""}.${ext}`;
      const key = `${job.workspaceId}/originals/${randomUUID().replace(/-/g, "")}/ai-result.${ext}`;
      await ctx.storage.put(key, Buffer.from(output.data), output.mimeType);
      const asset = await ctx.prisma.mediaAsset.create({
        data: {
          workspaceId: job.workspaceId, projectId: job.projectId ?? source?.projectId, folderId: source?.folderId, name,
          kind: output.kind === "video" ? "VIDEO" : "IMAGE", mimeType: output.mimeType, sizeBytes: BigInt(output.data.length),
          originalKey: key, uploadedById: job.userId, status: "PROCESSING",
        },
      });
      await addUsage(ctx.prisma, job.workspaceId, output.data.length);
      await ctx.prisma.aIJob.update({ where: { id: jobId }, data: { status: "SUCCEEDED", progress: 1, resultAssetId: asset.id, finishedAt: new Date() } });
      await ctx.enqueueMedia?.(asset.id);
    }
    await ctx.prisma.notification.create({ data: { userId: job.userId, type: "ai", title: `AI ${job.operation} finished${job.demo ? " (demo)" : ""}`, link: "/app/ai" } });
    await ctx.publish?.({ type: "ai.updated", workspaceId: job.workspaceId, jobId, status: "SUCCEEDED", progress: 1 });
    await ctx.publish?.({ type: "notification", userId: job.userId, title: `AI ${job.operation} finished${job.demo ? " (demo)" : ""}` });
  } catch (e) {
    const retryable = e instanceof AiProviderError && e.retryable;
    await ctx.prisma.aIJob.update({
      where: { id: jobId },
      data: retryable ? { status: "QUEUED", error: (e as Error).message.slice(0, 500) } : { status: "FAILED", error: (e as Error).message.slice(0, 500), finishedAt: new Date() },
    });
    await ctx.publish?.({ type: "ai.updated", workspaceId: job.workspaceId, jobId, status: retryable ? "QUEUED" : "FAILED", progress: 0 });
    if (retryable) throw e; // BullMQ retries with backoff
  }
}
