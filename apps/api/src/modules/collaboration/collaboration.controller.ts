import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { createCommentInput, setApprovalInput } from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";
import { z } from "zod";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, Public, hashToken, newToken, type AuthUser } from "../../common/auth";
import { ApiError, forbidden, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { assetDto, commentDto, makeSigner, projectDto } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";

@Controller()
export class CollaborationController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  // ── comments ──────────────────────────────────────────────────────
  @Get("projects/:pid/comments")
  async comments(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Query("assetId") assetId?: string) {
    await this.access.project(user.id, pid, "project.view");
    const rows = await this.prisma.comment.findMany({ where: { projectId: pid, ...(assetId ? { assetId } : {}) }, include: { author: true }, orderBy: { createdAt: "asc" } });
    return rows.map(commentDto);
  }

  @Post("projects/:pid/comments")
  async comment(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const { project } = await this.access.project(user.id, pid, "review.comment");
    const input = parse(createCommentInput, body);
    if (input.assetId && !(await this.prisma.mediaAsset.findFirst({ where: { id: input.assetId, workspaceId: project.workspaceId } }))) throw notFound("Media");
    if (input.parentId && !(await this.prisma.comment.findFirst({ where: { id: input.parentId, projectId: pid } }))) throw notFound("Parent comment");
    const c = await this.prisma.comment.create({
      data: { projectId: pid, authorId: user.id, body: input.body, assetId: input.assetId, timecodeSec: input.timecodeSec, region: input.region, parentId: input.parentId },
      include: { author: true },
    });
    await this.activity.notifyWorkspace(project.workspaceId, user.id, {
      type: "comment", title: `${user.name} commented on ${project.name}`, body: input.body.slice(0, 140), link: `/app/projects/${pid}`,
    });
    await this.activity.log(project.workspaceId, user.id, "comment.created", "comment", c.id);
    this.activity.emit({ type: "comment.created", workspaceId: project.workspaceId, projectId: pid, commentId: c.id, authorName: user.name });
    return commentDto(c);
  }

  @Patch("comments/:id")
  async updateComment(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.prisma.comment.findUnique({ where: { id } });
    if (!c) throw notFound("Comment");
    const { project } = await this.access.project(user.id, c.projectId, "review.comment");
    const input = parse(z.object({ body: z.string().trim().min(1).max(4000).optional(), resolved: z.boolean().optional() }), body);
    if (input.body !== undefined && c.authorId !== user.id) throw forbidden("Only the author can edit a comment");
    if (input.resolved !== undefined && c.authorId !== user.id) await this.access.require(user.id, project.workspaceId, "project.edit");
    const updated = await this.prisma.comment.update({ where: { id }, data: input, include: { author: true } });
    return commentDto(updated);
  }

  @HttpCode(204)
  @Delete("comments/:id")
  async deleteComment(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const c = await this.prisma.comment.findUnique({ where: { id } });
    if (!c) throw notFound("Comment");
    const { project } = await this.access.project(user.id, c.projectId, "project.view");
    if (c.authorId !== user.id) await this.access.require(user.id, project.workspaceId, "members.manage");
    await this.prisma.comment.delete({ where: { id } });
  }

  // ── approvals ─────────────────────────────────────────────────────
  @Get("projects/:pid/approvals")
  async approvals(@CurrentUser() user: AuthUser, @Param("pid") pid: string) {
    const { project } = await this.access.project(user.id, pid, "project.view");
    const rows = await this.prisma.approval.findMany({ where: { projectId: pid, version: project.headVersion }, include: { user: true } });
    return rows.map((a) => ({ userId: a.userId, name: a.user.name, status: a.status, note: a.note, version: a.version, createdAt: a.createdAt.toISOString() }));
  }

  @Post("projects/:pid/approvals")
  async approve(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const { project } = await this.access.project(user.id, pid, "review.approve");
    const input = parse(setApprovalInput, body);
    const a = await this.prisma.approval.upsert({
      where: { projectId_userId_version: { projectId: pid, userId: user.id, version: project.headVersion } },
      create: { projectId: pid, userId: user.id, version: project.headVersion, status: input.status, note: input.note },
      update: { status: input.status, note: input.note },
    });
    if (input.status === "CHANGES_REQUESTED") await this.prisma.project.update({ where: { id: pid }, data: { status: "IN_PROGRESS" } });
    await this.activity.notifyWorkspace(project.workspaceId, user.id, {
      type: "approval",
      title: `${user.name} ${input.status === "APPROVED" ? "approved" : input.status === "CHANGES_REQUESTED" ? "requested changes on" : "reset approval for"} ${project.name}`,
      body: input.note, link: `/app/projects/${pid}`,
    });
    return { status: a.status, version: a.version };
  }

  // ── review links ──────────────────────────────────────────────────
  @Post("projects/:pid/review-links")
  async createLink(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const { project } = await this.access.project(user.id, pid, "project.edit");
    const input = parse(z.object({ expiresInDays: z.number().int().min(1).max(90).default(14) }), body ?? {});
    const token = newToken();
    const r = await this.prisma.review.create({
      data: { projectId: pid, tokenHash: hashToken(token), version: project.headVersion, createdById: user.id, expiresAt: new Date(Date.now() + input.expiresInDays * 86400_000) },
    });
    await this.activity.log(project.workspaceId, user.id, "review.link_created", "review", r.id);
    return { id: r.id, token, expiresAt: r.expiresAt?.toISOString() };
  }

  @HttpCode(204)
  @Delete("review-links/:id")
  async revokeLink(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.review.findUnique({ where: { id } });
    if (!r) throw notFound("Review link");
    await this.access.project(user.id, r.projectId, "project.edit");
    await this.prisma.review.update({ where: { id }, data: { revokedAt: new Date() } });
  }

  /** Public, read-only review page data. Media URLs are short-lived signed links. */
  @Public()
  @Get("review/:token")
  async review(@Param("token") token: string) {
    const r = await this.prisma.review.findUnique({ where: { tokenHash: hashToken(token) }, include: { project: true } });
    if (!r || r.revokedAt || (r.expiresAt && r.expiresAt < new Date()) || r.project.deletedAt) throw new ApiError("NOT_FOUND", "This review link is invalid or has expired");
    const sign = makeSigner(this.storage, Math.min(this.config.SIGNED_URL_TTL_SEC, 1800));
    const media = await this.prisma.mediaAsset.findMany({
      where: { projectId: r.projectId, deletedAt: null, status: "READY" }, include: { metadata: true, tags: { include: { tag: true } } }, orderBy: { createdAt: "asc" }, take: 200,
    });
    const comments = await this.prisma.comment.findMany({ where: { projectId: r.projectId }, include: { author: true }, orderBy: { createdAt: "asc" } });
    return {
      project: await projectDto(r.project, sign),
      media: await Promise.all(media.map((m) => assetDto(m, sign))),
      comments: comments.map(commentDto),
      allowComments: r.allowComments,
    };
  }
}
