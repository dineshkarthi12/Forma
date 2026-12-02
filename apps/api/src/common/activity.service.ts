import { Inject, Injectable } from "@nestjs/common";
import type { RealtimeEvent } from "@forma/shared";
import { RealtimeService } from "../realtime/realtime.service";
import { PrismaService } from "./prisma.service";

/** Audit trail + in-app notifications. Failures here never break the main action. */
@Injectable()
export class ActivityService {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(RealtimeService) private realtime: RealtimeService) {}

  /** Pushes a realtime event to connected clients (never throws). */
  emit(event: RealtimeEvent) {
    void this.realtime.publish(event);
  }

  revokeRealtime(userId: string, workspaceId: string) {
    this.realtime.revokeWorkspace(userId, workspaceId);
  }

  async log(workspaceId: string, actorId: string, action: string, targetType: string, targetId?: string, meta?: object) {
    await this.prisma.activityLog
      .create({ data: { workspaceId, actorId, action, targetType, targetId, meta: meta ?? undefined } })
      .catch(() => undefined);
  }

  async notify(userIds: string[], n: { type: string; title: string; body?: string; link?: string }) {
    if (!userIds.length) return;
    await this.prisma.notification.createMany({ data: userIds.map((userId) => ({ userId, ...n })) }).catch(() => undefined);
    for (const userId of userIds) this.emit({ type: "notification", userId, title: n.title });
  }

  /** Notify every workspace member except the actor. */
  async notifyWorkspace(workspaceId: string, exceptUserId: string, n: { type: string; title: string; body?: string; link?: string }) {
    const members = await this.prisma.workspaceMember.findMany({ where: { workspaceId, NOT: { userId: exceptUserId } }, select: { userId: true } });
    await this.notify(members.map((m) => m.userId), n);
  }
}
