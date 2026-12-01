import { Inject, Injectable } from "@nestjs/common";
import { can, type Permission, type Role } from "@forma/shared";
import { ApiError, notFound } from "./errors";
import { PrismaService } from "./prisma.service";

export interface Membership {
  workspaceId: string;
  userId: string;
  role: Role;
}

/**
 * Central authorisation. Non-members get 404 (existence is not leaked);
 * members lacking a permission get 403.
 */
@Injectable()
export class AccessService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  async membership(userId: string, workspaceId: string): Promise<Membership> {
    const m = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
    if (!m) throw notFound("Workspace");
    return { workspaceId, userId, role: m.role as Role };
  }

  async require(userId: string, workspaceId: string, permission: Permission): Promise<Membership> {
    const m = await this.membership(userId, workspaceId);
    if (!can(m.role, permission)) throw new ApiError("FORBIDDEN", `Your role (${m.role.toLowerCase()}) cannot ${permission.replace(".", " ")}`);
    return m;
  }

  /** Resolves a project and checks permission in its workspace. */
  async project(userId: string, projectId: string, permission: Permission) {
    const p = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null } });
    if (!p) throw notFound("Project");
    const m = await this.require(userId, p.workspaceId, permission);
    return { project: p, membership: m };
  }

  async asset(userId: string, assetId: string, permission: Permission) {
    const a = await this.prisma.mediaAsset.findFirst({ where: { id: assetId, deletedAt: null }, include: { metadata: true, tags: { include: { tag: true } } } });
    if (!a) throw notFound("Media");
    const m = await this.require(userId, a.workspaceId, permission);
    return { asset: a, membership: m };
  }
}
