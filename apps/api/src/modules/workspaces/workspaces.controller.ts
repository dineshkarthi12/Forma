import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { canAssignRole, createWorkspaceInput, inviteMemberInput, paginationQuery, updateMemberInput, type MemberDto, type Role } from "@forma/shared";

import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, Public, hashToken, newToken, type AuthUser } from "../../common/auth";
import { ApiError, forbidden, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { pageArgs, toPage, workspaceDto } from "../../common/serialize";
import { parse } from "../../common/zod";
import { WorkspacesService } from "./workspaces.service";

@Controller("workspaces")
export class WorkspacesController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(WorkspacesService) private workspaces: WorkspacesService,
    @Inject(ActivityService) private activity: ActivityService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const ms = await this.prisma.workspaceMember.findMany({ where: { userId: user.id }, include: { workspace: { include: { storageUsage: true } } } });
    return ms.map((m) => workspaceDto(m.workspace, m.role, m.workspace.storageUsage?.usedBytes ?? 0));
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const w = await this.workspaces.create(user.id, parse(createWorkspaceInput, body));
    return workspaceDto(w, "OWNER", 0);
  }

  @Get(":wid")
  async get(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    const m = await this.access.membership(user.id, wid);
    const w = await this.prisma.workspace.findUniqueOrThrow({ where: { id: wid }, include: { storageUsage: true } });
    return workspaceDto(w, m.role, w.storageUsage?.usedBytes ?? 0);
  }

  @Patch(":wid")
  async rename(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    const m = await this.access.require(user.id, wid, "workspace.manage");
    const { name } = parse(createWorkspaceInput, body);
    const w = await this.prisma.workspace.update({ where: { id: wid }, data: { name }, include: { storageUsage: true } });
    return workspaceDto(w, m.role, w.storageUsage?.usedBytes ?? 0);
  }

  @Get(":wid/members")
  async members(@CurrentUser() user: AuthUser, @Param("wid") wid: string): Promise<MemberDto[]> {
    await this.access.membership(user.id, wid);
    const rows = await this.prisma.workspaceMember.findMany({ where: { workspaceId: wid }, include: { user: true }, orderBy: { joinedAt: "asc" } });
    return rows.map((r) => ({ userId: r.userId, name: r.user.name, email: r.user.email, role: r.role, joinedAt: r.joinedAt.toISOString() }));
  }

  /**
   * Creates an invitation. The raw token is returned once so an email service
   * (not yet configured) or the inviter can deliver the accept link.
   */
  @Post(":wid/invites")
  async invite(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    const m = await this.access.require(user.id, wid, "members.invite");
    const input = parse(inviteMemberInput, body);
    if (!canAssignRole(m.role, input.role)) throw forbidden(`You cannot invite someone as ${input.role.toLowerCase()}`);
    const existing = await this.prisma.workspaceMember.findFirst({ where: { workspaceId: wid, user: { email: input.email } } });
    if (existing) throw new ApiError("CONFLICT", "That person is already a member");
    const token = newToken();
    const invite = await this.prisma.invite.create({
      data: { workspaceId: wid, email: input.email, role: input.role, tokenHash: hashToken(token), invitedById: user.id, expiresAt: new Date(Date.now() + 7 * 86400_000) },
    });
    const invitee = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (invitee) await this.activity.notify([invitee.id], { type: "invite", title: `${user.name} invited you to a workspace`, link: `/invite/${token}` });
    await this.activity.log(wid, user.id, "member.invited", "invite", invite.id, { email: input.email, role: input.role });
    return { id: invite.id, email: invite.email, role: invite.role, expiresAt: invite.expiresAt.toISOString(), token };
  }

  @Get(":wid/invites")
  async invites(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.require(user.id, wid, "members.invite");
    const rows = await this.prisma.invite.findMany({ where: { workspaceId: wid, status: "PENDING", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
    return rows.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt.toISOString() }));
  }

  @HttpCode(204)
  @Delete(":wid/invites/:id")
  async revokeInvite(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Param("id") id: string) {
    await this.access.require(user.id, wid, "members.invite");
    const r = await this.prisma.invite.updateMany({ where: { id, workspaceId: wid, status: "PENDING" }, data: { status: "REVOKED" } });
    if (!r.count) throw notFound("Invite");
  }

  @Patch(":wid/members/:uid")
  async updateMember(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Param("uid") uid: string, @Body() body: unknown) {
    const actor = await this.access.require(user.id, wid, "members.manage");
    const { role } = parse(updateMemberInput, body);
    const target = await this.access.membership(uid, wid);
    if (!canAssignRole(actor.role, role) || !canAssignRole(actor.role, target.role)) throw forbidden("You cannot change this member's role");
    if (target.role === "OWNER" && role !== "OWNER") await this.assertAnotherOwner(wid, uid);
    await this.prisma.workspaceMember.update({ where: { workspaceId_userId: { workspaceId: wid, userId: uid } }, data: { role } });
    await this.activity.log(wid, user.id, "member.role_changed", "user", uid, { role });
    return { userId: uid, role };
  }

  @HttpCode(204)
  @Delete(":wid/members/:uid")
  async removeMember(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Param("uid") uid: string) {
    const target = await this.access.membership(uid, wid);
    if (uid !== user.id) {
      const actor = await this.access.require(user.id, wid, "members.manage");
      if (!canAssignRole(actor.role, target.role)) throw forbidden("You cannot remove this member");
    }
    if (target.role === "OWNER") await this.assertAnotherOwner(wid, uid);
    await this.prisma.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId: wid, userId: uid } } });
    this.activity.revokeRealtime(uid, wid);
    await this.activity.log(wid, user.id, "member.removed", "user", uid);
  }

  private async assertAnotherOwner(wid: string, uid: string) {
    const owners = await this.prisma.workspaceMember.count({ where: { workspaceId: wid, role: "OWNER", NOT: { userId: uid } } });
    if (!owners) throw new ApiError("CONFLICT", "A workspace must keep at least one owner");
  }

  @Get(":wid/activity")
  async activityLog(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Query() q: unknown) {
    await this.access.membership(user.id, wid);
    const { cursor, limit } = parse(paginationQuery, q);
    const rows = await this.prisma.activityLog.findMany({ where: { workspaceId: wid }, include: { actor: true }, orderBy: { createdAt: "desc" }, ...pageArgs(cursor, limit) });
    const page = toPage(rows, limit);
    return {
      items: page.items.map((a) => ({ id: a.id, actorName: a.actor.name, action: a.action, targetType: a.targetType, targetId: a.targetId, createdAt: a.createdAt.toISOString() })),
      nextCursor: page.nextCursor,
    };
  }
}

@Controller("invites")
export class InvitesController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(ActivityService) private activity: ActivityService) {}

  @Public()
  @Get(":token")
  async preview(@Param("token") token: string) {
    const inv = await this.prisma.invite.findUnique({ where: { tokenHash: hashToken(token) }, include: { workspace: true, invitedBy: true } });
    if (!inv || inv.status !== "PENDING" || inv.expiresAt < new Date()) throw notFound("Invitation");
    return { workspaceName: inv.workspace.name, invitedBy: inv.invitedBy.name, role: inv.role as Role, email: inv.email };
  }

  @Post(":token/accept")
  async accept(@CurrentUser() user: AuthUser, @Param("token") token: string) {
    const inv = await this.prisma.invite.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!inv || inv.status !== "PENDING" || inv.expiresAt < new Date()) throw notFound("Invitation");
    if (inv.email !== user.email.toLowerCase()) throw forbidden("This invitation was sent to a different email address");
    await this.prisma.$transaction([
      this.prisma.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId: user.id } },
        create: { workspaceId: inv.workspaceId, userId: user.id, role: inv.role },
        update: {},
      }),
      this.prisma.invite.update({ where: { id: inv.id }, data: { status: "ACCEPTED" } }),
    ]);
    await this.activity.log(inv.workspaceId, user.id, "member.joined", "user", user.id);
    await this.activity.notifyWorkspace(inv.workspaceId, user.id, { type: "member", title: `${user.name} joined the workspace` });
    return { workspaceId: inv.workspaceId };
  }
}

