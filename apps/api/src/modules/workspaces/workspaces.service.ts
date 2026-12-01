import { Inject, Injectable } from "@nestjs/common";
import type { CreateWorkspaceInput } from "@forma/shared";
import { PrismaService } from "../../common/prisma.service";

const PLAN_LIMITS = { FREE: 5n * 1024n ** 3n, PRO: 1024n ** 4n, STUDIO: 10n * 1024n ** 4n } as const;

@Injectable()
export class WorkspacesService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  private slugify(name: string) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "studio";
    return `${base}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async create(userId: string, input: CreateWorkspaceInput) {
    return this.prisma.workspace.create({
      data: {
        name: input.name,
        slug: this.slugify(input.name),
        storageLimitBytes: PLAN_LIMITS.FREE,
        members: { create: { userId, role: "OWNER" } },
        storageUsage: { create: {} },
      },
      include: { storageUsage: true },
    });
  }

  /** Adjusts the workspace's stored-bytes counter (can be negative). */
  async addUsage(workspaceId: string, delta: bigint | number) {
    await this.prisma.storageUsage.upsert({
      where: { workspaceId },
      create: { workspaceId, usedBytes: BigInt(delta) > 0n ? BigInt(delta) : 0n },
      update: { usedBytes: { increment: BigInt(delta) } },
    });
  }

  async remainingBytes(workspaceId: string): Promise<bigint> {
    const w = await this.prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, include: { storageUsage: true } });
    return w.storageLimitBytes - (w.storageUsage?.usedBytes ?? 0n);
  }
}
