import { Body, Controller, Get, Inject, Param, Post, Query } from "@nestjs/common";
import { AiProviderError, registryFromEnv } from "@forma/ai-adapters";
import { createAiJobInput, paginationQuery } from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";
import { z } from "zod";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { aiJobDto, makeSigner, pageArgs, toPage } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";
import { QueueService } from "../../jobs/queue.service";
import { WorkspacesService } from "../workspaces/workspaces.service";

/** Monthly AI job allowance per plan (billing-aware limit). */
export const AI_MONTHLY_LIMIT = { FREE: 25, PRO: 500, STUDIO: 5000 } as const;

/** Classical (non-AI) operations the ai-worker can perform locally. Always labelled as demo. */
export const CLASSICAL_PROVIDER = { id: "classical", name: "Classical processing (demo · not AI)", operations: ["upscale", "denoise"] as const };

@Controller()
export class AiController {
  private registry = registryFromEnv(process.env);

  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(WorkspacesService) private workspaces: WorkspacesService,
    @Inject(QueueService) private queues: QueueService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private sign = () => makeSigner(this.storage, this.config.SIGNED_URL_TTL_SEC);

  @Get("ai/providers")
  providers() {
    return [
      ...this.registry.list(),
      { id: CLASSICAL_PROVIDER.id, name: CLASSICAL_PROVIDER.name, operations: [...CLASSICAL_PROVIDER.operations], available: true, demo: true },
    ];
  }

  @Get("workspaces/:wid/ai/usage")
  async usage(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.membership(user.id, wid);
    const w = await this.prisma.workspace.findUniqueOrThrow({ where: { id: wid } });
    const since = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const used = await this.prisma.aIJob.count({ where: { workspaceId: wid, createdAt: { gte: since }, demo: false } });
    return { used, limit: AI_MONTHLY_LIMIT[w.plan], periodStart: since.toISOString() };
  }

  @Post("workspaces/:wid/ai/jobs")
  async create(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    await this.access.require(user.id, wid, "ai.run");
    const input = parse(createAiJobInput.extend({ allowDemo: z.boolean().default(false) }), body);
    let providerId: string;
    let demo = false;
    if (input.provider === CLASSICAL_PROVIDER.id || (!input.provider && input.allowDemo && (CLASSICAL_PROVIDER.operations as readonly string[]).includes(input.operation))) {
      if (!(CLASSICAL_PROVIDER.operations as readonly string[]).includes(input.operation))
        throw new ApiError("VALIDATION_FAILED", `Demo mode does not support ${input.operation}`);
      // Prefer a real provider when one is configured and no explicit demo was requested.
      try {
        providerId = input.provider ? CLASSICAL_PROVIDER.id : this.registry.resolve(input.operation).id;
      } catch {
        providerId = CLASSICAL_PROVIDER.id;
      }
      demo = providerId === CLASSICAL_PROVIDER.id;
    } else {
      try {
        providerId = this.registry.resolve(input.operation, input.provider).id;
      } catch (e) {
        if (e instanceof AiProviderError) throw new ApiError("PROVIDER_UNAVAILABLE", e.message);
        throw e;
      }
    }
    if (!demo) {
      const w = await this.prisma.workspace.findUniqueOrThrow({ where: { id: wid } });
      const since = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const used = await this.prisma.aIJob.count({ where: { workspaceId: wid, createdAt: { gte: since }, demo: false } });
      if (used >= AI_MONTHLY_LIMIT[w.plan]) throw new ApiError("QUOTA_EXCEEDED", `Your ${w.plan.toLowerCase()} plan includes ${AI_MONTHLY_LIMIT[w.plan]} AI jobs per month`);
    }
    if (input.inputAssetId) {
      const a = await this.prisma.mediaAsset.findFirst({ where: { id: input.inputAssetId, workspaceId: wid, deletedAt: null } });
      if (!a) throw notFound("Input media");
      if (a.status !== "READY") throw new ApiError("CONFLICT", "The input media is still processing");
    } else if (!["text-to-image", "text-to-video"].includes(input.operation)) {
      throw new ApiError("VALIDATION_FAILED", "Choose an input image or video");
    }
    const job = await this.prisma.aIJob.create({
      data: {
        workspaceId: wid, projectId: input.projectId, userId: user.id, operation: input.operation, provider: providerId, demo,
        prompt: input.prompt, params: input.params as object, inputAssetId: input.inputAssetId,
      },
    });
    await this.queues.enqueueAi({ aiJobId: job.id });
    await this.activity.log(wid, user.id, "ai.queued", "ai", job.id, { operation: input.operation, provider: providerId, demo });
    this.activity.emit({ type: "ai.updated", workspaceId: wid, jobId: job.id, status: job.status, progress: 0 });
    return aiJobDto(job, this.sign());
  }

  @Get("workspaces/:wid/ai/jobs")
  async list(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Query() q: unknown) {
    await this.access.require(user.id, wid, "ai.run");
    const { cursor, limit } = parse(paginationQuery, q);
    const rows = await this.prisma.aIJob.findMany({ where: { workspaceId: wid }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...pageArgs(cursor, limit) });
    const page = toPage(rows, limit);
    const keys = await this.resultKeys(page.items.map((j) => j.resultAssetId));
    const sign = this.sign();
    return { items: await Promise.all(page.items.map((j) => aiJobDto(j, sign, keys(j.resultAssetId)))), nextCursor: page.nextCursor };
  }

  @Get("ai/jobs/:id")
  async get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const j = await this.prisma.aIJob.findUnique({ where: { id } });
    if (!j) throw notFound("AI job");
    await this.access.require(user.id, j.workspaceId, "ai.run");
    const keys = await this.resultKeys([j.resultAssetId]);
    return { ...(await aiJobDto(j, this.sign(), keys(j.resultAssetId))), resultText: j.resultText };
  }

  /** Accept keeps the result as a new asset (originals are never overwritten); reject deletes it. */
  @Post("ai/jobs/:id/decision")
  async decide(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { decision } = parse(z.object({ decision: z.enum(["ACCEPTED", "REJECTED"]) }), body);
    const j = await this.prisma.aIJob.findUnique({ where: { id } });
    if (!j) throw notFound("AI job");
    await this.access.require(user.id, j.workspaceId, "ai.run");
    if (j.status !== "SUCCEEDED") throw new ApiError("CONFLICT", "Only finished jobs can be accepted or rejected");
    if (decision === "REJECTED" && j.resultAssetId) {
      const a = await this.prisma.mediaAsset.update({ where: { id: j.resultAssetId }, data: { deletedAt: new Date() } });
      for (const k of [a.originalKey, a.thumbKey, a.previewKey]) if (k) await this.storage.delete(k).catch(() => undefined);
      await this.workspaces.addUsage(j.workspaceId, -a.sizeBytes);
    }
    const updated = await this.prisma.aIJob.update({ where: { id }, data: { decision } });
    const keys = await this.resultKeys([updated.resultAssetId]);
    return aiJobDto(updated, this.sign(), decision === "ACCEPTED" ? keys(updated.resultAssetId) : null);
  }

  @Post("ai/jobs/:id/retry")
  async retry(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const j = await this.prisma.aIJob.findUnique({ where: { id } });
    if (!j) throw notFound("AI job");
    await this.access.require(user.id, j.workspaceId, "ai.run");
    if (j.status !== "FAILED") throw new ApiError("CONFLICT", "Only failed jobs can be retried");
    const updated = await this.prisma.aIJob.update({ where: { id }, data: { status: "QUEUED", error: null, progress: 0 } });
    await this.queues.enqueueAi({ aiJobId: `${id}` });
    return aiJobDto(updated, this.sign());
  }

  private async resultKeys(ids: Array<string | null>) {
    const list = ids.filter((x): x is string => !!x);
    const rows = list.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: list }, deletedAt: null }, select: { id: true, previewKey: true, originalKey: true } }) : [];
    const m = new Map(rows.map((r) => [r.id, r.previewKey ?? r.originalKey]));
    return (id: string | null) => (id ? m.get(id) ?? null : null);
  }
}
