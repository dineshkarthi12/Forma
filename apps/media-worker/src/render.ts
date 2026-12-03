import { parseDocument } from "@forma/project-core";
import { compileFfmpegRender, EXPORT_PRESETS, type ExportPresetId, type SourceInfo } from "@forma/video-engine";
import { probe, runRender } from "@forma/video-engine/node";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { addUsage, downloadToTemp, withTempDir, type WorkerContext } from "./context";
import { embeddedFontBytes } from "@forma/image-engine";

/** Burned-in captions use the editor's caption font (bundled Inter Bold, OFL). */
const CAPTION_FONT = { family: "Inter", file: "Inter-Bold.ttf", data: embeddedFontBytes("inter-bold") };

/**
 * Renders a project's timeline (at the version recorded on the export job)
 * with the shared FFmpeg compiler, validates the output with ffprobe and
 * stores it. Observes cancellation requested through the API.
 */
export async function processRender(ctx: WorkerContext, exportJobId: string): Promise<void> {
  const job = await ctx.prisma.exportJob.findUnique({ where: { id: exportJobId } });
  if (!job || job.status === "CANCELLED" || job.status === "SUCCEEDED") return;
  await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { status: "RUNNING", progress: 0, error: null } });
  const emit = (status: string, progress: number) =>
    ctx.publish?.({ type: "export.updated", workspaceId: job.workspaceId, exportJobId: job.id, projectId: job.projectId, status, progress });
  await emit("RUNNING", 0);
  const abort = new AbortController();
  const poll = setInterval(async () => {
    const j = await ctx.prisma.exportJob.findUnique({ where: { id: job.id }, select: { status: true } }).catch(() => null);
    if (j?.status === "CANCELLED") abort.abort();
  }, 2000);
  try {
    await withTempDir(async (dir) => {
      const version = await ctx.prisma.projectVersion.findUniqueOrThrow({ where: { projectId_number: { projectId: job.projectId, number: job.version } } });
      const doc = parseDocument(version.document);
      if (!doc.timeline) throw new Error("This project has no timeline");
      const ids = [...new Set(doc.timeline.tracks.flatMap((t) => t.clips.map((c) => c.assetId).filter((x): x is string => !!x)))];
      // Scope asset lookups to the job's workspace: a document cannot reference other tenants' media.
      const assets = await ctx.prisma.mediaAsset.findMany({ where: { id: { in: ids }, workspaceId: job.workspaceId, deletedAt: null }, include: { metadata: true } });
      const missing = ids.filter((id) => !assets.some((a) => a.id === id));
      if (missing.length) throw new Error(`${missing.length} clip(s) reference media that is missing or was deleted`);
      const sources = new Map<string, SourceInfo>();
      for (const a of assets) {
        const path = await downloadToTemp(ctx.storage, a.originalKey, dir, `${a.id}-${a.name}`);
        const m = (a.metadata?.data ?? {}) as { hasVideo?: boolean; hasAudio?: boolean };
        sources.set(a.id, {
          path,
          still: a.kind === "IMAGE",
          hasVideo: a.kind === "IMAGE" || (m.hasVideo ?? a.kind === "VIDEO"),
          hasAudio: a.kind === "AUDIO" || (m.hasAudio ?? false),
        });
      }
      const preset = EXPORT_PRESETS[job.preset as ExportPresetId];
      if (!preset) throw new Error(`Unknown export preset ${job.preset}`);
      const output = join(dir, `out.${preset.ext}`);
      const compiled = compileFfmpegRender(doc.timeline, (id) => sources.get(id), { preset: job.preset as ExportPresetId, output, workDir: dir, captionFont: CAPTION_FONT });
      let last = 0;
      await runRender(compiled, {
        workDir: dir,
        ffmpegPath: ctx.ffmpeg,
        signal: abort.signal,
        onProgress: (p) => {
          if (p - last >= 0.02 || p === 1) {
            last = p;
            void ctx.prisma.exportJob.update({ where: { id: job.id }, data: { progress: Math.min(0.99, p) } }).catch(() => undefined);
            void emit("RUNNING", Math.min(0.99, p));
          }
        },
      });
      // Validate before publishing: the file must decode and have the expected streams.
      const info = await probe(output, ctx.ffprobe);
      if (!(info.durationSec > 0)) throw new Error("Render produced an empty file");
      if (preset.video.length && !info.video) throw new Error("Render produced no video stream");
      const size = (await stat(output)).size;
      const key = `${job.workspaceId}/exports/${job.id}/${job.fileName.replace(/[^\w.-]+/g, "_").toLowerCase()}`;
      await ctx.storage.put(key, createReadStream(output), preset.ext === "mp4" ? "video/mp4" : preset.ext === "mov" ? "video/quicktime" : "audio/wav");
      await ctx.prisma.exportJob.update({
        where: { id: job.id },
        data: { status: "SUCCEEDED", progress: 1, outputKey: key, outputBytes: BigInt(size), warnings: compiled.warnings, finishedAt: new Date() },
      });
      await addUsage(ctx.prisma, job.workspaceId, size);
      await ctx.prisma.notification.create({
        data: { userId: job.userId, type: "export", title: `Export ready: ${job.fileName}`, link: `/app/projects/${job.projectId}` },
      });
      await emit("SUCCEEDED", 1);
      await ctx.publish?.({ type: "notification", userId: job.userId, title: `Export ready: ${job.fileName}` });
    });
  } catch (e) {
    const cancelled = abort.signal.aborted;
    const stderr = (e as { stderr?: string }).stderr?.split("\n").filter(Boolean).slice(-3).join(" | ");
    await ctx.prisma.exportJob.update({
      where: { id: job.id },
      data: cancelled
        ? { status: "CANCELLED", finishedAt: new Date() }
        : { status: "FAILED", error: `${(e as Error).message}${stderr ? ` — ${stderr}` : ""}`.slice(0, 1000), finishedAt: new Date() },
    });
    await emit(cancelled ? "CANCELLED" : "FAILED", 0);
    if (!cancelled) {
      await ctx.publish?.({ type: "notification", userId: job.userId, title: `Export failed: ${job.fileName}` });
      await ctx.prisma.notification.create({ data: { userId: job.userId, type: "export", title: `Export failed: ${job.fileName}`, body: (e as Error).message.slice(0, 200) } });
      throw e;
    }
  } finally {
    clearInterval(poll);
  }
}
