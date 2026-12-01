import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { listMediaQuery, updateMediaInput } from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";
import { z } from "zod";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { assetDto, makeSigner, pageArgs, toPage } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";
import { WorkspacesService } from "../workspaces/workspaces.service";

const include = { metadata: true, tags: { include: { tag: true } } } as const;

@Controller()
export class MediaController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(WorkspacesService) private workspaces: WorkspacesService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private sign = () => makeSigner(this.storage, this.config.SIGNED_URL_TTL_SEC);

  @Get("workspaces/:wid/media")
  async list(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Query() q: unknown) {
    await this.access.require(user.id, wid, "media.view");
    const query = parse(listMediaQuery, q);
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        workspaceId: wid,
        deletedAt: null,
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.folderId ? { folderId: query.folderId } : {}),
        ...(query.favorite ? { favorite: true } : {}),
        ...(query.q
          ? { OR: [{ name: { contains: query.q, mode: "insensitive" as const } }, { tags: { some: { tag: { name: { equals: query.q.toLowerCase() } } } } }] }
          : {}),
      },
      include,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...pageArgs(query.cursor, query.limit),
    });
    const page = toPage(rows, query.limit);
    const sign = this.sign();
    return { items: await Promise.all(page.items.map((a) => assetDto(a, sign))), nextCursor: page.nextCursor };
  }

  @Get("media/:id")
  async get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const { asset } = await this.access.asset(user.id, id, "media.view");
    return assetDto(asset, this.sign());
  }

  @Patch("media/:id")
  async update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { asset } = await this.access.asset(user.id, id, "media.upload");
    const { tags, folderId, ...rest } = parse(updateMediaInput, body);
    if (folderId) {
      const f = await this.prisma.mediaFolder.findFirst({ where: { id: folderId, workspaceId: asset.workspaceId } });
      if (!f) throw notFound("Folder");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mediaAsset.update({ where: { id }, data: { ...rest, ...(folderId !== undefined ? { folderId } : {}) } });
      if (tags) {
        await tx.mediaTag.deleteMany({ where: { assetId: id } });
        for (const name of [...new Set(tags.map((t) => t.toLowerCase()))]) {
          const tag = await tx.tag.upsert({ where: { workspaceId_name: { workspaceId: asset.workspaceId, name } }, create: { workspaceId: asset.workspaceId, name }, update: {} });
          await tx.mediaTag.create({ data: { assetId: id, tagId: tag.id } });
        }
      }
    });
    const updated = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id }, include });
    return assetDto(updated, this.sign());
  }

  /** Deletes the asset and all of its stored objects; storage usage is credited back. */
  @HttpCode(204)
  @Delete("media/:id")
  async remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const { asset } = await this.access.asset(user.id, id, "media.delete");
    await this.prisma.mediaAsset.update({ where: { id }, data: { deletedAt: new Date() } });
    for (const key of [asset.originalKey, asset.thumbKey, asset.previewKey, asset.proxyKey]) if (key) await this.storage.delete(key).catch(() => undefined);
    await this.workspaces.addUsage(asset.workspaceId, -asset.sizeBytes);
    await this.activity.log(asset.workspaceId, user.id, "media.deleted", "media", id, { name: asset.name });
  }

  @Get("media/:id/download")
  async download(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const { asset } = await this.access.asset(user.id, id, "media.view");
    return { url: await this.storage.signedGetUrl(asset.originalKey, this.config.SIGNED_URL_TTL_SEC, { downloadName: asset.name }) };
  }

  /** Server-side audio waveform peaks (written by the media worker) for timeline drawing. */
  @Get("media/:id/waveform")
  async waveform(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const { asset } = await this.access.asset(user.id, id, "media.view");
    const key = (asset.metadata?.data as { waveformKey?: string } | undefined)?.waveformKey;
    if (!key) throw notFound("Waveform");
    return { url: await this.storage.signedGetUrl(key, this.config.SIGNED_URL_TTL_SEC) };
  }

  // ── folders & collections ─────────────────────────────────────────
  @Get("workspaces/:wid/folders")
  async folders(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.require(user.id, wid, "media.view");
    const rows = await this.prisma.mediaFolder.findMany({ where: { workspaceId: wid }, orderBy: { name: "asc" }, include: { _count: { select: { media: true } } } });
    return rows.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, count: f._count.media }));
  }

  @Post("workspaces/:wid/folders")
  async createFolder(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    await this.access.require(user.id, wid, "media.upload");
    const input = parse(z.object({ name: z.string().trim().min(1).max(80), parentId: z.string().max(64).optional() }), body);
    if (input.parentId && !(await this.prisma.mediaFolder.findFirst({ where: { id: input.parentId, workspaceId: wid } }))) throw notFound("Parent folder");
    const dup = await this.prisma.mediaFolder.findFirst({ where: { workspaceId: wid, parentId: input.parentId ?? null, name: input.name } });
    if (dup) throw new ApiError("CONFLICT", "A folder with that name already exists here");
    const f = await this.prisma.mediaFolder.create({ data: { workspaceId: wid, name: input.name, parentId: input.parentId } });
    return { id: f.id, name: f.name, parentId: f.parentId, count: 0 };
  }

  @Get("workspaces/:wid/collections")
  async collections(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.require(user.id, wid, "media.view");
    const rows = await this.prisma.collection.findMany({ where: { workspaceId: wid }, orderBy: { name: "asc" }, include: { _count: { select: { items: true } } } });
    return rows.map((c) => ({ id: c.id, name: c.name, count: c._count.items }));
  }

  @Post("workspaces/:wid/collections")
  async createCollection(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    await this.access.require(user.id, wid, "media.upload");
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), body);
    const c = await this.prisma.collection.upsert({ where: { workspaceId_name: { workspaceId: wid, name } }, create: { workspaceId: wid, name }, update: {} });
    return { id: c.id, name: c.name };
  }

  @Post("collections/:cid/items")
  async addToCollection(@CurrentUser() user: AuthUser, @Param("cid") cid: string, @Body() body: unknown) {
    const c = await this.prisma.collection.findUnique({ where: { id: cid } });
    if (!c) throw notFound("Collection");
    await this.access.require(user.id, c.workspaceId, "media.upload");
    const { assetIds } = parse(z.object({ assetIds: z.array(z.string().max(64)).min(1).max(500) }), body);
    const valid = await this.prisma.mediaAsset.findMany({ where: { id: { in: assetIds }, workspaceId: c.workspaceId, deletedAt: null }, select: { id: true } });
    await this.prisma.collectionItem.createMany({ data: valid.map((a) => ({ collectionId: cid, assetId: a.id })), skipDuplicates: true });
    return { added: valid.length };
  }
}
