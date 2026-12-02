import { Body, Controller, Get, Inject, Param, Post } from "@nestjs/common";
import { createExportInput, createPhotoExportInput } from "@forma/shared";
import { EXPORT_PRESETS } from "@forma/video-engine";
import type { StorageAdapter } from "@forma/storage";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { exportDto, makeSigner } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";
import { QueueService } from "../../jobs/queue.service";

@Controller()
export class ExportsController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(QueueService) private queues: QueueService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private sign = () => makeSigner(this.storage, this.config.SIGNED_URL_TTL_SEC);

  /** Queues a cloud render of the project's head version timeline. */
  @Post("projects/:pid/exports")
  async create(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const input = parse(createExportInput, { ...(body as object), projectId: pid });
    const { project } = await this.access.project(user.id, pid, "export.create");
    await this.access.require(user.id, project.workspaceId, "export.create");
    const head = await this.prisma.projectVersion.findUnique({ where: { projectId_number: { projectId: pid, number: project.headVersion } } });
    const timeline = (head?.document as { timeline?: { tracks?: Array<{ clips: unknown[] }> } } | undefined)?.timeline;
    if (!timeline?.tracks?.some((t) => t.clips.length)) throw new ApiError("VALIDATION_FAILED", "The timeline is empty — add clips before exporting");
    const preset = EXPORT_PRESETS[input.preset];
    const base = (input.fileName ?? project.name).replace(/[^\w .-]+/g, "_").slice(0, 120);
    const job = await this.prisma.exportJob.create({
      data: { workspaceId: project.workspaceId, projectId: pid, userId: user.id, preset: input.preset, fileName: `${base}.${preset.ext}`, version: project.headVersion },
    });
    await this.queues.enqueueRender({ exportJobId: job.id });
    await this.activity.log(project.workspaceId, user.id, "export.queued", "export", job.id, { preset: input.preset });
    this.activity.emit({ type: "export.updated", workspaceId: project.workspaceId, exportJobId: job.id, projectId: pid, status: job.status, progress: 0 });
    return exportDto(job, this.sign());
  }

  /** Queues a full-resolution render of a photo's saved edit (used by mobile; available to all clients). */
  @Post("projects/:pid/photo-exports")
  async createPhoto(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const input = parse(createPhotoExportInput, body);
    const { project } = await this.access.project(user.id, pid, "export.create");
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id: input.assetId, workspaceId: project.workspaceId, deletedAt: null } });
    if (!asset) throw notFound("Photo");
    if (asset.kind !== "IMAGE" && asset.kind !== "RAW") throw new ApiError("VALIDATION_FAILED", "Only photos can be exported this way");
    if (asset.kind === "RAW" && !asset.previewKey) throw new ApiError("CONFLICT", "This RAW file has no preview to render yet");
    const ext = input.format === "jpeg" ? "jpg" : input.format === "tiff" ? "tif" : input.format;
    const job = await this.prisma.exportJob.create({
      data: {
        workspaceId: project.workspaceId, projectId: pid, userId: user.id, preset: `photo-${input.format}`, version: project.headVersion,
        fileName: `${asset.name.replace(/\.[^.]+$/, "").replace(/[^\w .-]+/g, "_").slice(0, 120)}-edit.${ext}`,
        assetId: asset.id, params: { quality: input.quality, maxEdge: input.maxEdge, bitDepth: input.bitDepth },
      },
    });
    await this.queues.enqueueRender({ exportJobId: job.id });
    this.activity.emit({ type: "export.updated", workspaceId: project.workspaceId, exportJobId: job.id, projectId: pid, status: job.status, progress: 0 });
    return exportDto(job, this.sign());
  }

  @Get("projects/:pid/exports")
  async list(@CurrentUser() user: AuthUser, @Param("pid") pid: string) {
    await this.access.project(user.id, pid, "project.view");
    const rows = await this.prisma.exportJob.findMany({ where: { projectId: pid }, orderBy: { createdAt: "desc" }, take: 50 });
    const sign = this.sign();
    return Promise.all(rows.map((j) => exportDto(j, sign)));
  }

  @Get("exports/:id")
  async get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const j = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!j) throw notFound("Export");
    await this.access.require(user.id, j.workspaceId, "project.view");
    return { ...(await exportDto(j, this.sign())), warnings: j.warnings };
  }

  @Post("exports/:id/cancel")
  async cancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const j = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!j) throw notFound("Export");
    await this.access.require(user.id, j.workspaceId, "export.create");
    if (j.status !== "QUEUED" && j.status !== "RUNNING") throw new ApiError("CONFLICT", "This export has already finished");
    const updated = await this.prisma.exportJob.update({ where: { id }, data: { status: "CANCELLED", finishedAt: new Date() } });
    await this.queues.cancelRender(id);
    this.activity.emit({ type: "export.updated", workspaceId: j.workspaceId, exportJobId: id, projectId: j.projectId, status: "CANCELLED", progress: j.progress });
    return exportDto(updated, this.sign());
  }
}
