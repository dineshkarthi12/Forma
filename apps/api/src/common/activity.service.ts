import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

/** Audit trail + in-app notifications. Failures here never break the main action. */
@Injectable()
export class ActivityService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  async log(workspaceId: string, actorId: string, action: string, targetType: string, targetId?: string, meta?: object) {
    await this.prisma.activityLog
      .create({ data: { workspaceId, actorId, action, targetType, targetId, meta: meta ?? undefined } })
      .catch(() => undefined);
  }

  async notify(userIds: string[], n: { type: string; title: string; body?: string; link?: string }) {
    if (!userIds.length) return;
    await this.prisma.notification.createMany({ data: userIds.map((userId) => ({ userId, ...n })) }).catch(() => undefined);
  }

  /** Notify every workspace member except the actor. */
  async notifyWorkspace(workspaceId: string, exceptUserId: string, n: { type: string; title: string; body?: string; link?: string }) {
    const members = await this.prisma.workspaceMember.findMany({ where: { workspaceId, NOT: { userId: exceptUserId } }, select: { userId: true } });
    await this.notify(members.map((m) => m.userId), n);
  }
}
