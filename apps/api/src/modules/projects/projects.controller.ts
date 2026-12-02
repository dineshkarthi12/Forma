import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { emptyDocument, parseDocument, DocumentError } from "@forma/project-core";
import { createProjectInput, listProjectsQuery, paginationQuery, saveVersionInput, updateProjectInput } from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { makeSigner, pageArgs, projectDto, toPage, versionDto } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";

@Controller()
export class ProjectsController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private sign = () => makeSigner(this.storage, this.config.SIGNED_URL_TTL_SEC);

  private async coverKeys(projects: Array<{ id: string; coverAssetId: string | null }>) {
    const ids = projects.map((p) => p.coverAssetId).filter((x): x is string => !!x);
    const covers = ids.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true, thumbKey: true } }) : [];
    const byId = new Map(covers.map((c) => [c.id, c.thumbKey]));
    // fall back to the most recent image/video thumbnail in the project
    const missing = projects.filter((p) => !p.coverAssetId).map((p) => p.id);
    if (missing.length) {
      const recent = await this.prisma.mediaAsset.findMany({
        where: { projectId: { in: missing }, thumbKey: { not: null }, deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { projectId: true, thumbKey: true },
      });
      for (const r of recent) if (r.projectId && !byId.has(`p:${r.projectId}`)) byId.set(`p:${r.projectId}`, r.thumbKey);
    }
    return (p: { id: string; coverAssetId: string | null }) => (p.coverAssetId ? byId.get(p.coverAssetId) : byId.get(`p:${p.id}`)) ?? null;
  }

  @Get("workspaces/:wid/projects")
  async list(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Query() q: unknown) {
    await this.access.require(user.id, wid, "project.view");
    const query = parse(listProjectsQuery, q);
    const rows = await this.prisma.project.findMany({
      where: {
        workspaceId: wid,
        deletedAt: null,
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.status ? { status: query.status } : { status: { not: "ARCHIVED" } }),
        ...(query.q ? { name: { contains: query.q, mode: "insensitive" as const } } : {}),
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      ...pageArgs(query.cursor, query.limit),
    });
    const page = toPage(rows, query.limit);
    const cover = await this.coverKeys(page.items);
    const sign = this.sign();
    return { items: await Promise.all(page.items.map((p) => projectDto(p, sign, cover(p)))), nextCursor: page.nextCursor };
  }

  @Post("workspaces/:wid/projects")
  async create(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    await this.access.require(user.id, wid, "project.create");
    const input = parse(createProjectInput, body);
    const project = await this.prisma.$transaction(async (tx) => {
      const p = await tx.project.create({
        data: { workspaceId: wid, name: input.name, kind: input.kind, description: input.description, createdById: user.id, headVersion: 1 },
      });
      await tx.projectVersion.create({
        data: { projectId: p.id, number: 1, baseVersion: 0, document: emptyDocument(input.kind) as object, client: "server", authorId: user.id, message: "Created" },
      });
      return p;
    });
    await this.activity.log(wid, user.id, "project.created", "project", project.id, { name: project.name });
    return projectDto(project, this.sign(), null);
  }

  @Get("projects/:pid")
  async get(@CurrentUser() user: AuthUser, @Param("pid") pid: string) {
    const { project } = await this.access.project(user.id, pid, "project.view");
    const cover = await this.coverKeys([project]);
    return projectDto(project, this.sign(), cover(project));
  }

  @Patch("projects/:pid")
  async update(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const { project } = await this.access.project(user.id, pid, "project.edit");
    const input = parse(updateProjectInput, body);
    if (input.status === "APPROVED") await this.access.require(user.id, project.workspaceId, "review.approve");
    if (input.coverAssetId) {
      const a = await this.prisma.mediaAsset.findFirst({ where: { id: input.coverAssetId, workspaceId: project.workspaceId, deletedAt: null } });
      if (!a) throw notFound("Cover media");
    }
    const p = await this.prisma.project.update({ where: { id: pid }, data: input });
    await this.activity.log(project.workspaceId, user.id, "project.updated", "project", pid, input);
    const cover = await this.coverKeys([p]);
    return projectDto(p, this.sign(), cover(p));
  }

  @HttpCode(204)
  @Delete("projects/:pid")
  async remove(@CurrentUser() user: AuthUser, @Param("pid") pid: string) {
    const { project } = await this.access.project(user.id, pid, "project.delete");
    await this.prisma.project.update({ where: { id: pid }, data: { deletedAt: new Date() } });
    await this.activity.log(project.workspaceId, user.id, "project.deleted", "project", pid);
  }

  @Get("projects/:pid/versions")
  async versions(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Query() q: unknown) {
    await this.access.project(user.id, pid, "project.view");
    const { cursor, limit } = parse(paginationQuery, q);
    const rows = await this.prisma.projectVersion.findMany({ where: { projectId: pid }, include: { author: true }, orderBy: { number: "desc" }, ...pageArgs(cursor, limit) });
    const page = toPage(rows, limit);
    return { items: page.items.map((v) => versionDto(v)), nextCursor: page.nextCursor };
  }

  /** `head` or a version number. */
  @Get("projects/:pid/versions/:n")
  async version(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Param("n") n: string) {
    const { project } = await this.access.project(user.id, pid, "project.view");
    const number = n === "head" ? project.headVersion : Number(n);
    if (!Number.isInteger(number)) throw notFound("Version");
    const v = await this.prisma.projectVersion.findUnique({ where: { projectId_number: { projectId: pid, number } }, include: { author: true } });
    if (!v) throw notFound("Version");
    return versionDto(v, true);
  }

  /**
   * Saves a new version. Optimistic concurrency: `baseVersion` must equal the
   * current head, otherwise 409 VERSION_CONFLICT with the head so the client
   * can merge (see @forma/project-core mergeDocuments).
   */
  @Post("projects/:pid/versions")
  async save(@CurrentUser() user: AuthUser, @Param("pid") pid: string, @Body() body: unknown) {
    const { project } = await this.access.project(user.id, pid, "project.edit");
    const input = parse(saveVersionInput, body);
    let document;
    try {
      document = parseDocument(input.document);
    } catch (e) {
      if (e instanceof DocumentError) throw new ApiError("VALIDATION_FAILED", e.message, e.problems);
      throw e;
    }
    if (JSON.stringify(document).length > 5_000_000) throw new ApiError("PAYLOAD_TOO_LARGE", "Project document exceeds 5 MB");
    const created = await this.prisma.$transaction(async (tx) => {
      // Conditional increment = atomic compare-and-swap on headVersion.
      const bumped = await tx.project.updateMany({ where: { id: pid, headVersion: input.baseVersion }, data: { headVersion: { increment: 1 } } });
      if (bumped.count === 0) return null;
      return tx.projectVersion.create({
        data: { projectId: pid, number: input.baseVersion + 1, baseVersion: input.baseVersion, document: document as object, message: input.message, client: input.client, authorId: user.id },
        include: { author: true },
      });
    });
    if (!created) {
      const head = await this.prisma.projectVersion.findUniqueOrThrow({
        where: { projectId_number: { projectId: pid, number: (await this.prisma.project.findUniqueOrThrow({ where: { id: pid } })).headVersion } },
        include: { author: true },
      });
      throw new ApiError("VERSION_CONFLICT", `The project changed since version ${input.baseVersion}`, { head: versionDto(head, true) });
    }
    await this.activity.log(project.workspaceId, user.id, "project.saved", "project", pid, { version: created.number, client: input.client });
    this.activity.emit({ type: "project.saved", workspaceId: project.workspaceId, projectId: pid, version: created.number, client: input.client, authorId: user.id });
    return versionDto(created);
  }
}
